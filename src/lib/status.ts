/** Shows a message in a status line, marked as an error or not. */
export function showStatus(line: HTMLElement, message: string, isError = false): void {
  line.textContent = message;
  line.classList.toggle('error', isError);
}
