// Keyboard, mouse-aim (pointer lock) and gamepad input.
export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.pressed = new Set();
    this.invert = localStorage.getItem('ag_invert') === '1';
    this.mouseAim = false;
    this.mdx = 0; this.mdy = 0;
    this.canvas = canvas;
    addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === canvas) { this.mdx += e.movementX; this.mdy += e.movementY; }
    });
    addEventListener('mousedown', (e) => { if (document.pointerLockElement === canvas) { if (e.button === 0) this.keys.add('Mouse0'); if (e.button === 2) this.keys.add('Mouse2'); } });
    addEventListener('mouseup', (e) => { if (e.button === 0) this.keys.delete('Mouse0'); if (e.button === 2) this.keys.delete('Mouse2'); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { this.mouseAim = document.pointerLockElement === canvas; this.aimReset = true; });
  }
  lockPointer() { try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ } }
  unlockPointer() { if (document.pointerLockElement) document.exitPointerLock(); }
  down(...codes) { return codes.some((c) => this.keys.has(c)); }
  hit(code) { return this.pressed.has(code); }
  endFrame() { this.pressed.clear(); this.mdx = 0; this.mdy = 0; }

  read() {
    const k = (a) => this.down(...a) ? 1 : 0;
    let pitch = k(['KeyS', 'ArrowDown']) - k(['KeyW', 'ArrowUp']);
    if (this.invert) pitch = -pitch;
    let turn = k(['KeyD', 'ArrowRight']) - k(['KeyA', 'ArrowLeft']);
    let roll = k(['KeyE']) - k(['KeyQ']);
    let boost = this.down('Space', 'ShiftLeft', 'ShiftRight', 'Mouse0');
    let brake = this.down('ControlLeft', 'ControlRight', 'KeyX', 'AltLeft', 'Mouse2');
    // gamepad
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const dz = (v) => (Math.abs(v) < 0.12 ? 0 : v);
      turn += dz(p.axes[0] || 0);
      pitch += (this.invert ? -1 : 1) * dz(p.axes[1] || 0);
      roll += dz(p.axes[2] || 0);
      if (p.buttons[7]?.value > 0.3 || p.buttons[0]?.pressed) boost = true;
      if (p.buttons[6]?.value > 0.3) brake = true;
      if (p.buttons[3]?.pressed && !this._padY) this.pressed.add('KeyC');
      this._padY = p.buttons[3]?.pressed;
      if (p.buttons[2]?.pressed && !this._padX) this.pressed.add('KeyO');
      this._padX = p.buttons[2]?.pressed;
      if (p.buttons[9]?.pressed && !this._padS) this.pressed.add('Escape');
      this._padS = p.buttons[9]?.pressed;
    }
    const cl = (v) => Math.max(-1, Math.min(1, v));
    return { pitch: cl(pitch), turn: cl(turn), roll: cl(roll), boost, brake, keysSteer: pitch !== 0 || turn !== 0 };
  }
}
