//go:build linux

package main

import (
	"log"
	"math"
	"syscall"
	"time"
)

func syncSystemClock(unixSec int64) {
	if unixSec < 1700000000 {
		return
	}
	diff := math.Abs(float64(time.Now().Unix() - unixSec))
	if diff < 3 {
		return
	}
	tv := syscall.Timeval{Sec: unixSec, Usec: 0}
	if err := syscall.Settimeofday(&tv); err != nil {
		log.Printf("[time] settimeofday(%d) failed: %v", unixSec, err)
		return
	}
	log.Printf("[time] synced system clock to %s (drift was %.0fs)", time.Unix(unixSec, 0).UTC().Format(time.RFC3339), diff)
}
