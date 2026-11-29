// @label Drip 808
// Drippy Beats original 808 bass: a punchy sine with drive and FL-style slides.
// Play a note while another one is still held (overlapping notes) and the pitch glides to it without retriggering.
// @group Tone orange
// @param punch 12 0 24 linear st
// @param decay 1.4 0.05 8 exp s
// @param drive 2.5 1 12 exp
// @param tone 2400 80 12000 exp Hz
// @group Slide blue
// @param slide 0.09 0.005 1 exp s
// @param slideAlways false
// @group Out green
// @param release 0.12 0.005 2 exp s
// @param level 0.8
class Processor {
    held = []
    punch = 12
    decay = 1.4
    drive = 2.5
    tone = 2400
    slide = 0.09
    slideAlways = 0
    release = 0.12
    level = 0.8
    phase = 0
    logFreq = Math.log(65.41)
    targetLogFreq = Math.log(65.41)
    amp = 0
    env = 0
    pitchEnv = 0
    gate = false
    velocity = 0.8
    lowpass = 0
    sounding = false
    paramChanged(label, value) {this[label] = value}
    #frequencyOf(pitch, cent) {return Math.log(440 * Math.pow(2, (pitch - 69 + cent / 100) / 12))}
    noteOn(pitch, velocity, cent, id) {
        const glide = this.sounding && (this.held.length > 0 || this.slideAlways > 0.5)
        this.held.push({id, pitch, cent, velocity})
        this.targetLogFreq = this.#frequencyOf(pitch, cent)
        if (glide) {return} // slide: keep the envelope running, only the pitch moves
        this.logFreq = this.targetLogFreq
        this.velocity = velocity
        this.env = 1
        this.pitchEnv = 1
        this.gate = true
        this.sounding = true
    }
    noteOff(id) {
        const index = this.held.findIndex(note => note.id === id)
        if (index === -1) {return}
        this.held.splice(index, 1)
        if (this.held.length > 0) {
            const last = this.held[this.held.length - 1]
            this.targetLogFreq = this.#frequencyOf(last.pitch, last.cent)
        } else {
            this.gate = false
        }
    }
    reset() {
        this.held.length = 0
        this.gate = false
        this.release = Math.min(this.release, 0.01)
    }
    process(output, block) {
        if (!this.sounding) {return}
        const [outL, outR] = output
        const decayCoef = Math.exp(-1 / (this.decay * sampleRate))
        const releaseCoef = Math.exp(-1 / (this.release * sampleRate))
        const glideCoef = 1 - Math.exp(-1 / (this.slide * sampleRate))
        const punchCoef = Math.exp(-1 / (0.028 * sampleRate))
        const lowpassCoef = 1 - Math.exp(-2 * Math.PI * this.tone / sampleRate)
        const drive = this.drive, norm = 1 / Math.tanh(drive)
        for (let s = block.s0; s < block.s1; s++) {
            this.logFreq += (this.targetLogFreq - this.logFreq) * glideCoef
            const frequency = Math.exp(this.logFreq) * Math.pow(2, this.punch * this.pitchEnv / 12)
            this.pitchEnv *= punchCoef
            this.env *= this.gate ? decayCoef : releaseCoef
            this.amp += (this.env * this.velocity - this.amp) * 0.02 // 1ms de-click
            this.phase += frequency / sampleRate
            if (this.phase >= 1) {this.phase -= 1}
            const raw = Math.tanh(Math.sin(this.phase * 2 * Math.PI) * drive) * norm
            this.lowpass += (raw - this.lowpass) * lowpassCoef
            const sample = this.lowpass * this.amp * this.level
            outL[s] += sample
            outR[s] += sample
        }
        if (!this.gate && this.amp < 0.0001) {this.sounding = false; this.amp = 0}
    }
}
