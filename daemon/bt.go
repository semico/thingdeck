//go:build linux

package main

import (
	"bufio"
	"encoding/json"
	"log"
	"os"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

const (
	afBluetooth   = 31
	btprotoRFCOMM = 3
)

// Linux struct sockaddr_rc (10 bytes on arm64/x86_64)
type sockaddrRC struct {
	Family  uint16
	Bdaddr  [6]byte
	Channel uint8
	_       uint8
}

type RFCOMMAgent struct {
	file *os.File
	wmu  sync.Mutex
}

func (a *RFCOMMAgent) Transport() string { return "bluetooth" }

func (a *RFCOMMAgent) WriteJSON(v any) error {
	data, err := json.Marshal(v)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	a.wmu.Lock()
	defer a.wmu.Unlock()
	_, err = a.file.Write(data)
	return err
}

func (a *RFCOMMAgent) Close() error {
	return a.file.Close()
}

func startBluetoothServer(hub *Hub, channel uint8) {
	for {
		fd, err := syscall.Socket(afBluetooth, syscall.SOCK_STREAM, btprotoRFCOMM)
		if err != nil {
			log.Printf("[bt] socket open failed (%v), retrying in 5s", err)
			time.Sleep(5 * time.Second)
			continue
		}

		addr := sockaddrRC{
			Family:  afBluetooth,
			Channel: channel,
		}
		_, _, errno := syscall.Syscall(
			syscall.SYS_BIND,
			uintptr(fd),
			uintptr(unsafe.Pointer(&addr)),
			unsafe.Sizeof(addr),
		)
		if errno != 0 {
			_ = syscall.Close(fd)
			log.Printf("[bt] bind channel %d failed (%v), retrying in 5s", channel, errno)
			time.Sleep(5 * time.Second)
			continue
		}

		if err := syscall.Listen(fd, 4); err != nil {
			_ = syscall.Close(fd)
			log.Printf("[bt] listen channel %d failed (%v), retrying in 5s", channel, err)
			time.Sleep(5 * time.Second)
			continue
		}

		log.Printf("[bt] RFCOMM server listening on channel %d", channel)

		for {
			nfd, _, errno := syscall.Syscall(syscall.SYS_ACCEPT, uintptr(fd), 0, 0)
			if errno != 0 {
				log.Printf("[bt] accept error: %v", errno)
				time.Sleep(time.Second)
				continue
			}
			f := os.NewFile(nfd, "rfcomm-client")
			go handleRFCOMMClient(hub, f)
		}
	}
}

func handleRFCOMMClient(hub *Hub, f *os.File) {
	agent := &RFCOMMAgent{file: f}
	hub.addAgent(agent)
	defer hub.removeAgent(agent)

	_ = agent.WriteJSON(map[string]any{
		"type":   "hello",
		"config": hub.store.Get(),
	})

	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 64*1024), 4*1024*1024)
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		hub.handleAgentMessage(agent, line)
	}
}
