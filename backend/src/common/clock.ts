/** Injectable clock so due-time behaviour can be tested deterministically. */
export class Clock {
  now(): Date {
    return new Date()
  }
}
