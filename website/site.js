(function () {
  const html = document.documentElement
  const buttons = Array.from(document.querySelectorAll('[data-set-lang]'))
  const initial = localStorage.getItem('aibridge-site-lang') ||
    (navigator.language && navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en')

  function setLanguage(lang) {
    const next = lang === 'en' ? 'en' : 'zh'
    html.dataset.lang = next
    html.lang = next === 'zh' ? 'zh-CN' : 'en'
    localStorage.setItem('aibridge-site-lang', next)
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.setLang === next))
    }
  }

  for (const button of buttons) {
    button.addEventListener('click', () => setLanguage(button.dataset.setLang))
  }
  setLanguage(initial)

  for (const button of document.querySelectorAll('.install')) {
    let timer = null
    button.addEventListener('click', async () => {
      const code = button.querySelector('code')
      const original = code ? code.textContent : 'npm install -g ai-computer-bridge'
      let copied = false
      try {
        await navigator.clipboard.writeText(original)
        copied = true
      } catch (error) {
        const area = document.createElement('textarea')
        area.value = original
        document.body.appendChild(area)
        area.select()
        copied = document.execCommand('copy')
        area.remove()
      }
      if (code) {
        code.textContent = copied
          ? (html.dataset.lang === 'zh' ? '已复制' : 'Copied')
          : (html.dataset.lang === 'zh' ? '请手动复制' : 'Copy failed')
      }
      button.classList.toggle('copied', copied)
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (code) code.textContent = original
        button.classList.remove('copied')
      }, 1400)
    })
  }
})()
