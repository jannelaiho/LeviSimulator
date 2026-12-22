export class OncePerFrame {
  private raf = 0;

  constructor(private run: () => void) {}

  ask(): void {
    this.raf ||= requestAnimationFrame(() => {
      this.raf = 0;
      this.run();
    });
  }

  cancel(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
