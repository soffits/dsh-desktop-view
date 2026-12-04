export const PING_INTERVAL_MS = 25_000

export function keepAlive(socket, { intervalMs = PING_INTERVAL_MS, beat, setTimer = setInterval, clearTimer = clearInterval } = {}) {
  let answered = true
  const onPong = () => { answered = true }
  socket.on('pong', onPong)
  const timer = setTimer(() => {
    if (socket.readyState !== socket.OPEN) return
    if (!answered) {
      socket.terminate()
      return
    }
    answered = false
    socket.ping()
    beat?.()
  }, intervalMs)
  timer?.unref?.()
  const stop = () => {
    clearTimer(timer)
    socket.off('pong', onPong)
  }
  socket.once('close', stop)
  return stop
}
