(() => {
  const original = window.fetch.bind(window)
  window.fetch = (input, init) => original(input, { ...init, credentials: 'same-origin' })
})()
