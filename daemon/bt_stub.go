//go:build !linux

package main

func startBluetoothServer(hub *Hub, channel uint8) {
	// Bluetooth RFCOMM server is only active on Car Thing (Linux).
}
