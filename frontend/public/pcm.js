// The AudioContext resamples microphone input to 16 kHz before this worklet.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunk = new Int16Array(1600)
    this.n = 0
    this.port.onmessage = () => {
      if (this.n) this.port.postMessage(this.chunk.slice(0,this.n))
      this.port.postMessage(null)
      this.stopped = true
    }
  }
  process(inputs) {
    if (this.stopped) return false
    for (const v of inputs[0]?.[0] ?? []) {
      this.chunk[this.n++] = Math.round(Math.max(-1,Math.min(1,v))*32767)
      if (this.n === this.chunk.length) {
        this.port.postMessage(this.chunk)
        this.n = 0
      }
    }
    return true
  }
}
registerProcessor('capture', Capture)
