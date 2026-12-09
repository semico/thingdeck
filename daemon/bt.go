//go:build linux

package main

import (
	"bufio"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"regexp"
	"strings"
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

type BTDeviceInfo struct {
	Address   string `json:"address"`
	Name      string `json:"name"`
	Paired    bool   `json:"paired"`
	Trusted   bool   `json:"trusted"`
	Connected bool   `json:"connected"`
}

type BTStatusInfo struct {
	Powered      bool           `json:"powered"`
	Discoverable bool           `json:"discoverable"`
	Pairable     bool           `json:"pairable"`
	Alias        string         `json:"alias"`
	Address      string         `json:"address"`
	Devices      []BTDeviceInfo `json:"devices"`
}

func busctlSet(path, iface, prop, sig, val string) error {
	return exec.Command("busctl", "set-property", "org.bluez", path, iface, prop, sig, val).Run()
}

func busctlGetString(path, iface, prop string) string {
	out, err := exec.Command("busctl", "get-property", "org.bluez", path, iface, prop).Output()
	if err != nil {
		return ""
	}
	s := strings.TrimSpace(string(out))
	// Format: s "Thing Deck"
	if idx := strings.IndexByte(s, '"'); idx >= 0 {
		s = s[idx+1:]
		if end := strings.LastIndexByte(s, '"'); end >= 0 {
			return s[:end]
		}
	}
	return s
}

func busctlGetBool(path, iface, prop string) bool {
	out, err := exec.Command("busctl", "get-property", "org.bluez", path, iface, prop).Output()
	if err != nil {
		return false
	}
	return strings.Contains(string(out), "true")
}

func addrToObjectPath(addr string) string {
	clean := strings.ToUpper(strings.TrimSpace(addr))
	clean = strings.ReplaceAll(clean, ":", "_")
	clean = strings.ReplaceAll(clean, "-", "_")
	return "/org/bluez/hci0/dev_" + clean
}

var devPathRe = regexp.MustCompile(`/org/bluez/hci0/dev_[0-9A-F_]{17}`)

func listBlueZDevices() []BTDeviceInfo {
	out, err := exec.Command("busctl", "tree", "--list", "org.bluez").Output()
	if err != nil {
		return []BTDeviceInfo{}
	}
	seen := map[string]bool{}
	var res []BTDeviceInfo
	for _, line := range strings.Split(string(out), "\n") {
		p := strings.TrimSpace(line)
		if !devPathRe.MatchString(p) || seen[p] {
			continue
		}
		// Skip nested GATT service paths
		if strings.Count(p, "/") != 4 {
			continue
		}
		seen[p] = true
		addr := busctlGetString(p, "org.bluez.Device1", "Address")
		if addr == "" {
			continue
		}
		name := busctlGetString(p, "org.bluez.Device1", "Alias")
		if name == "" {
			name = busctlGetString(p, "org.bluez.Device1", "Name")
		}
		if name == "" {
			name = addr
		}
		res = append(res, BTDeviceInfo{
			Address:   addr,
			Name:      name,
			Paired:    busctlGetBool(p, "org.bluez.Device1", "Paired"),
			Trusted:   busctlGetBool(p, "org.bluez.Device1", "Trusted"),
			Connected: busctlGetBool(p, "org.bluez.Device1", "Connected"),
		})
	}
	return res
}

func getBTStatus() BTStatusInfo {
	return BTStatusInfo{
		Powered:      busctlGetBool("/org/bluez/hci0", "org.bluez.Adapter1", "Powered"),
		Discoverable: busctlGetBool("/org/bluez/hci0", "org.bluez.Adapter1", "Discoverable"),
		Pairable:     busctlGetBool("/org/bluez/hci0", "org.bluez.Adapter1", "Pairable"),
		Alias:        busctlGetString("/org/bluez/hci0", "org.bluez.Adapter1", "Alias"),
		Address:      busctlGetString("/org/bluez/hci0", "org.bluez.Adapter1", "Address"),
		Devices:      listBlueZDevices(),
	}
}

func configureBluetoothAdapter() {
	for i := 0; i < 20; i++ {
		if busctlGetString("/org/bluez/hci0", "org.bluez.Adapter1", "Address") != "" {
			break
		}
		time.Sleep(2 * time.Second)
	}
	_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Powered", "b", "true")
	_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Alias", "s", "Thing Deck")
	_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Pairable", "b", "true")
	_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "PairableTimeout", "u", "0")
	_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Discoverable", "b", "true")
	_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "DiscoverableTimeout", "u", "0")

	// Auto-trust paired devices so incoming macOS RFCOMM connections are never blocked
	for _, dev := range listBlueZDevices() {
		if dev.Paired && !dev.Trusted {
			_ = busctlSet(addrToObjectPath(dev.Address), "org.bluez.Device1", "Trusted", "b", "true")
			log.Printf("[bt] auto-trusted paired device %s (%s)", dev.Name, dev.Address)
		}
	}
	log.Printf("[bt] adapter ready: alias=%q addr=%s discoverable=%v",
		busctlGetString("/org/bluez/hci0", "org.bluez.Adapter1", "Alias"),
		busctlGetString("/org/bluez/hci0", "org.bluez.Adapter1", "Address"),
		busctlGetBool("/org/bluez/hci0", "org.bluez.Adapter1", "Discoverable"),
	)
}

func registerBluetoothRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/bt/status", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(getBTStatus())
	})

	mux.HandleFunc("/api/bt/discoverable", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Enabled bool `json:"enabled"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req)
		val := "false"
		if req.Enabled {
			val = "true"
			_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Powered", "b", "true")
			_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Pairable", "b", "true")
			_ = busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "DiscoverableTimeout", "u", "0")
		}
		err := busctlSet("/org/bluez/hci0", "org.bluez.Adapter1", "Discoverable", "b", val)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": err == nil, "status": getBTStatus()})
	})

	mux.HandleFunc("/api/bt/trust", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Address string `json:"address"`
			Trusted bool   `json:"trusted"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req)
		val := "false"
		if req.Trusted {
			val = "true"
		}
		err := busctlSet(addrToObjectPath(req.Address), "org.bluez.Device1", "Trusted", "b", val)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": err == nil, "status": getBTStatus()})
	})

	mux.HandleFunc("/api/bt/disconnect", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Address string `json:"address"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req)
		err := exec.Command("busctl", "call", "org.bluez", addrToObjectPath(req.Address), "org.bluez.Device1", "Disconnect").Run()
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": err == nil, "status": getBTStatus()})
	})

	mux.HandleFunc("/api/bt/forget", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Address string `json:"address"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req)
		err := exec.Command("busctl", "call", "org.bluez", "/org/bluez/hci0", "org.bluez.Adapter1", "RemoveDevice", "o", addrToObjectPath(req.Address)).Run()
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": err == nil, "status": getBTStatus()})
	})
}

func runBluetoothPairingAgent() {
	for {
		cmd := exec.Command("bluetoothctl")
		stdin, err := cmd.StdinPipe()
		if err != nil {
			log.Printf("[bt] agent stdin failed: %v", err)
			time.Sleep(5 * time.Second)
			continue
		}
		stdout, err := cmd.StdoutPipe()
		if err != nil {
			log.Printf("[bt] agent stdout failed: %v", err)
			time.Sleep(5 * time.Second)
			continue
		}
		cmd.Stderr = cmd.Stdout
		if err := cmd.Start(); err != nil {
			log.Printf("[bt] agent start failed: %v", err)
			time.Sleep(5 * time.Second)
			continue
		}

		go func() {
			time.Sleep(500 * time.Millisecond)
			_, _ = io.WriteString(stdin, "agent NoInputNoOutput\n")
			time.Sleep(300 * time.Millisecond)
			_, _ = io.WriteString(stdin, "default-agent\n")
			log.Printf("[bt] registered persistent NoInputNoOutput pairing agent")
		}()

		scanner := bufio.NewScanner(stdout)
		for scanner.Scan() {
			txt := scanner.Text()
			low := strings.ToLower(txt)
			if strings.Contains(low, "(yes/no)") || strings.Contains(low, "confirm passkey") || strings.Contains(low, "authorize service") {
				log.Printf("[bt] auto-accepting pairing prompt: %s", txt)
				_, _ = io.WriteString(stdin, "yes\n")
			}
		}
		_ = stdin.Close()
		_ = cmd.Wait()
		time.Sleep(2 * time.Second)
	}
}

func startBluetoothServer(hub *Hub, channel uint8) {
	go runBluetoothPairingAgent()
	go func() {
		configureBluetoothAdapter()
		// Periodically auto-trust newly paired devices
		t := time.NewTicker(10 * time.Second)
		defer t.Stop()
		for range t.C {
			for _, dev := range listBlueZDevices() {
				if dev.Paired && !dev.Trusted {
					_ = busctlSet(addrToObjectPath(dev.Address), "org.bluez.Device1", "Trusted", "b", "true")
					log.Printf("[bt] auto-trusted paired device %s (%s)", dev.Name, dev.Address)
				}
			}
		}
	}()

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
	scanner.Buffer(make([]byte, 64*1024), 24*1024*1024)
	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}
		hub.handleAgentMessage(agent, line)
	}
}
