//go:build !linux

package main

func syncSystemClock(unixSec int64) {}
