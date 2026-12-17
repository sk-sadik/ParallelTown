/**
 * sirenAudio.ts — Web Audio API emergency siren controller.
 *
 * Synthesizes a clean two-tone control-room alert siren without external audio
 * files or packages. Handles browser autoplay restrictions and SSR/test envs
 * cleanly.
 */

class SirenController {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private sweepTimer: number | null = null;
  private running = false;
  private highTone = false;

  isSupported(): boolean {
    return (
      typeof window !== "undefined" &&
      (typeof window.AudioContext !== "undefined" ||
        typeof (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext !== "undefined")
    );
  }

  start(): boolean {
    if (this.running) return true;
    if (!this.isSupported()) return false;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        void this.ctx.resume().catch(() => {});
      }

      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(680, this.ctx.currentTime);

      // Gentle envelope so the alert is audible without clipping
      gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.06, this.ctx.currentTime + 0.08);

      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();

      this.osc = osc;
      this.gain = gain;
      this.running = true;
      this.highTone = false;

      this.sweepTimer = window.setInterval(() => {
        if (!this.ctx || !this.osc) return;
        this.highTone = !this.highTone;
        const targetHz = this.highTone ? 920 : 640;
        try {
          this.osc.frequency.setTargetAtTime(
            targetHz,
            this.ctx.currentTime,
            0.09,
          );
        } catch {
          // ignore if context closed
        }
      }, 550);

      return this.ctx.state === "running";
    } catch {
      this.stop();
      return false;
    }
  }

  stop(): void {
    if (this.sweepTimer !== null) {
      window.clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
    if (this.osc) {
      try {
        this.osc.stop();
        this.osc.disconnect();
      } catch {
        // ignore already stopped
      }
      this.osc = null;
    }
    if (this.gain) {
      try {
        this.gain.disconnect();
      } catch {
        // ignore
      }
      this.gain = null;
    }
    this.running = false;
  }

  isRunning(): boolean {
    return this.running;
  }

  isContextSuspended(): boolean {
    return this.ctx?.state === "suspended";
  }
}

export const sirenAudio = new SirenController();
