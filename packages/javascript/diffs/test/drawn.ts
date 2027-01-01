/** Waits until the browser has drawn a page. It leaves the content of a file out before that. */
export async function drawn(): Promise<void> {
  for (let frame = 0; frame < 2; frame++) {
    await new Promise((done) => {
      requestAnimationFrame(done);
    });
  }
}
