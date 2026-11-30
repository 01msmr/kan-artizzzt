/**
 * Roomscale-Begrenzung (WebXR `bounded-floor`): Polygon in Koordinaten des Referenzraums der App (local-floor), x/z in Metern.
 * Auf der Quest liefert der Browser das Polygon nur im Roomscale-Modus; im Stationary-Modus fehlt es oder ist winzig.
 */
export class BoundsTracker {
  polygon: [number, number][] | null = null;
  private space: any = null;
  private sig = '';
  private injected = false;

  async start(session: XRSession): Promise<void> {
    this.polygon = null; this.sig = ''; this.injected = false; this.space = null;
    try { this.space = await (session as any).requestReferenceSpace('bounded-floor'); } catch { this.space = null; }
    this.space?.addEventListener?.('reset', () => { this.sig = ''; });
  }

  stop(): void { this.space = null; if (!this.injected) this.polygon = null; }

  /** Für Tests und Diagnose: Polygon (local-floor-Koordinaten) direkt setzen. */
  setPolygon(p: [number, number][] | null): void { this.polygon = p; this.injected = p !== null; }

  get available(): boolean { return !!this.polygon && this.polygon.length >= 3; }

  /** Einmal pro Frame: Polygon in den App-Referenzraum umrechnen (der bounded-floor-Raum hat einen eigenen Ursprung). */
  update(frame: XRFrame, local: XRReferenceSpace): void {
    if (this.injected || !this.space) return;
    const geo: DOMPointReadOnly[] | undefined = this.space.boundsGeometry;
    if (!geo || geo.length < 3) { this.polygon = null; this.sig = ''; return; }
    const pose = frame.getPose(this.space, local);
    if (!pose) return;
    const m = pose.transform.matrix;
    const pts = geo.map((q) => [m[0] * q.x + m[8] * q.z + m[12], m[2] * q.x + m[10] * q.z + m[14]] as [number, number]);
    const sig = pts.map((q) => `${q[0].toFixed(2)},${q[1].toFixed(2)}`).join('|');
    if (sig !== this.sig) { this.sig = sig; this.polygon = pts; }
  }
}
