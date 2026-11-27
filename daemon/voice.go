package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"os/exec"
	"sync"
	"time"
)

const (
	voiceSampleRate   = 16000
	voiceMaxSeconds   = 25
	voiceMaxSamples   = voiceSampleRate * voiceMaxSeconds
	voiceChunkSamples = 1280 // 80ms @ 16kHz
)

type VoiceManager struct {
	hub        *Hub
	mu         sync.Mutex
	recording  bool
	cmd        *exec.Cmd
	doneCh     chan struct{}
	samples    []int32
	locale     string
	pressEnter bool
	startedAt  time.Time
	canceled   bool
}

func NewVoiceManager(hub *Hub) *VoiceManager {
	return &VoiceManager{hub: hub}
}

func (v *VoiceManager) IsRecording() bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.recording
}

func (v *VoiceManager) Start(locale string, pressEnter bool) (bool, string) {
	v.mu.Lock()
	if v.recording {
		v.mu.Unlock()
		return true, "正在录音"
	}
	if locale == "" {
		locale = "zh-CN"
	}

	cmd := exec.Command("arecord", "-q", "-D", "hw:0,0", "-f", "S32_LE", "-r", "16000", "-c", "1", "-t", "raw")
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		v.mu.Unlock()
		return false, "麦克风初始化失败: " + err.Error()
	}
	if err := cmd.Start(); err != nil {
		v.mu.Unlock()
		return false, "无法启动录音: " + err.Error()
	}

	v.recording = true
	v.cmd = cmd
	v.doneCh = make(chan struct{})
	v.samples = make([]int32, 0, voiceSampleRate*5)
	v.locale = locale
	v.pressEnter = pressEnter
	v.startedAt = time.Now()
	v.canceled = false
	v.mu.Unlock()

	v.hub.broadcastToDevices(map[string]any{
		"type":      "voice_state",
		"state":     "recording",
		"level":     0,
		"elapsedMs": 0,
		"locale":    locale,
	})

	go v.readLoop(cmd, stdout)
	return true, "开始语音输入"
}

func (v *VoiceManager) readLoop(cmd *exec.Cmd, stdout io.ReadCloser) {
	defer func() {
		_ = stdout.Close()
		_ = cmd.Wait()
		v.mu.Lock()
		doneCh := v.doneCh
		v.recording = false
		v.cmd = nil
		v.mu.Unlock()
		if doneCh != nil {
			close(doneCh)
		}
	}()

	buf := make([]byte, voiceChunkSamples*4)
	for {
		n, err := io.ReadFull(stdout, buf)
		if n >= 4 {
			count := n / 4
			var sumSq float64
			chunk := make([]int32, count)
			for i := 0; i < count; i++ {
				s := int32(binary.LittleEndian.Uint32(buf[i*4 : i*4+4]))
				chunk[i] = s
				f := float64(s) / 2147483648.0
				sumSq += f * f
			}
			rms := math.Sqrt(sumSq / float64(count))
			// Scale Superbird MEMS PDM RMS (ambient ~0.006, speech ~0.02-0.12) to 0..100
			level := int(math.Min(100, math.Max(0, (rms-0.004)*1600)))

			v.mu.Lock()
			if len(v.samples)+count <= voiceMaxSamples {
				v.samples = append(v.samples, chunk...)
			}
			elapsed := time.Since(v.startedAt).Milliseconds()
			hitMax := len(v.samples) >= voiceMaxSamples
			loc := v.locale
			v.mu.Unlock()

			v.hub.broadcastToDevices(map[string]any{
				"type":      "voice_state",
				"state":     "recording",
				"level":     level,
				"elapsedMs": elapsed,
				"locale":    loc,
			})

			if hitMax {
				go v.Stop()
				return
			}
		}
		if err != nil {
			return
		}
	}
}

func (v *VoiceManager) Stop() (bool, string) {
	v.mu.Lock()
	if !v.recording {
		v.mu.Unlock()
		return false, "未在录音"
	}
	cmd := v.cmd
	doneCh := v.doneCh
	locale := v.locale
	pressEnter := v.pressEnter
	v.mu.Unlock()

	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	if doneCh != nil {
		select {
		case <-doneCh:
		case <-time.After(2 * time.Second):
		}
	}

	v.mu.Lock()
	samples := v.samples
	canceled := v.canceled
	v.samples = nil
	v.mu.Unlock()

	if canceled {
		v.hub.broadcastToDevices(map[string]any{"type": "voice_state", "state": "idle"})
		return true, "已取消"
	}
	if len(samples) < voiceSampleRate/4 {
		v.hub.broadcastToDevices(map[string]any{
			"type":  "voice_state",
			"state": "error",
			"error": "说话时间太短",
		})
		return false, "说话时间太短"
	}

	wav := encodeNormalizedWAV(samples, voiceSampleRate)
	b64 := base64.StdEncoding.EncodeToString(wav)

	v.hub.broadcastToDevices(map[string]any{
		"type":   "voice_state",
		"state":  "transcribing",
		"locale": locale,
	})

	go func() {
		res := v.hub.callAgentRPC(map[string]any{
			"kind":       "voice_transcribe",
			"audioB64":   b64,
			"locale":     locale,
			"pressEnter": pressEnter,
		}, 25*time.Second)

		if res.OK {
			log.Printf("[voice] transcribed (%d bytes wav): %q", len(wav), res.Output)
			v.hub.broadcastToDevices(map[string]any{
				"type":  "voice_state",
				"state": "done",
				"text":  res.Output,
			})
		} else {
			log.Printf("[voice] transcribe failed: %s", res.Error)
			v.hub.broadcastToDevices(map[string]any{
				"type":  "voice_state",
				"state": "error",
				"error": res.Error,
			})
		}
	}()

	return true, "正在识别..."
}

func (v *VoiceManager) Cancel() (bool, string) {
	v.mu.Lock()
	if !v.recording {
		v.mu.Unlock()
		v.hub.broadcastToDevices(map[string]any{"type": "voice_state", "state": "idle"})
		return true, "已取消"
	}
	v.canceled = true
	cmd := v.cmd
	v.mu.Unlock()

	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
	}
	v.hub.broadcastToDevices(map[string]any{"type": "voice_state", "state": "idle"})
	return true, "已取消"
}

func (v *VoiceManager) Toggle(locale string, pressEnter bool) (bool, string) {
	if v.IsRecording() {
		return v.Stop()
	}
	return v.Start(locale, pressEnter)
}

// encodeNormalizedWAV converts Superbird S32_LE mono PCM to DC-removed, auto-gained S16_LE WAV.
func encodeNormalizedWAV(samples []int32, sampleRate int) []byte {
	n := len(samples)
	var sum float64
	for _, s := range samples {
		sum += float64(s)
	}
	mean := sum / float64(n)

	var peak float64
	centered := make([]float64, n)
	for i, s := range samples {
		val := float64(s) - mean
		centered[i] = val
		if a := math.Abs(val); a > peak {
			peak = a
		}
	}

	// Normalize to ~85% of int16 max, capping gain to avoid amplifying pure silence into loud static
	target := 27850.0
	gain := 0.0
	if peak > 1000.0 {
		gain = target / peak
		maxGain := 28.0 / 65536.0
		if gain > maxGain {
			gain = maxGain
		}
	}

	dataSize := uint32(n * 2)
	var buf bytes.Buffer
	buf.Grow(44 + int(dataSize))

	// RIFF WAV header (PCM 16-bit mono)
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(36+dataSize))
	buf.WriteString("WAVE")
	buf.WriteString("fmt ")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1)) // PCM
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1)) // Mono
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sampleRate))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sampleRate*2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	_ = binary.Write(&buf, binary.LittleEndian, dataSize)

	for _, c := range centered {
		v := c * gain
		if v > 32767 {
			v = 32767
		} else if v < -32768 {
			v = -32768
		}
		_ = binary.Write(&buf, binary.LittleEndian, int16(v))
	}
	return buf.Bytes()
}

func registerVoiceRoutes(mux *http.ServeMux, vm *VoiceManager) {
	handle := func(w http.ResponseWriter, r *http.Request, op string) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method != http.MethodPost {
			http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
			return
		}
		var req struct {
			Locale     string `json:"locale"`
			PressEnter bool   `json:"pressEnter"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&req)

		var ok bool
		var msg string
		switch op {
		case "start":
			ok, msg = vm.Start(req.Locale, req.PressEnter)
		case "stop":
			ok, msg = vm.Stop()
		case "cancel":
			ok, msg = vm.Cancel()
		default:
			ok, msg = vm.Toggle(req.Locale, req.PressEnter)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": ok, "message": msg, "recording": vm.IsRecording()})
	}

	mux.HandleFunc("/api/voice/start", func(w http.ResponseWriter, r *http.Request) { handle(w, r, "start") })
	mux.HandleFunc("/api/voice/stop", func(w http.ResponseWriter, r *http.Request) { handle(w, r, "stop") })
	mux.HandleFunc("/api/voice/toggle", func(w http.ResponseWriter, r *http.Request) { handle(w, r, "toggle") })
	mux.HandleFunc("/api/voice/cancel", func(w http.ResponseWriter, r *http.Request) { handle(w, r, "cancel") })
	_ = fmt.Sprintf("")
}
