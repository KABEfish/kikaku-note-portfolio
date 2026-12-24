// 印刷用のページを組み立て、Wordでも同じ見出しの前で改ページできるよう原稿に印を付ける。
export function paginate(source, proof) {
  for (const heading of source.querySelectorAll('h2')) delete heading.dataset.startPage
  let area
  function nextPage() {
    const sheet = document.createElement('div')
    sheet.className = 'proof-page'
    area = document.createElement('div')
    area.className = 'proof-page-body'
    const number = document.createElement('footer')
    number.textContent = proof.childElementCount + 1
    sheet.append(area, number)
    proof.append(sheet)
  }
  const overflow = () => area.scrollHeight > area.clientHeight
  function place(block) {
    area.append(block)
    if (!overflow()) return
    if (area.childElementCount > 1) {
      nextPage()
      area.append(block)
      if (!overflow()) return
    }
    // 1ページに収まらない項目だけを分割し、見出しは先頭に残す。
    const text = block.querySelector('p') || block
    if (block.querySelector('table')) return
    const chars = Array.from(text.textContent)
    let start = 0,
      part = text
    while (overflow() && start < chars.length) {
      let low = start + 1,
        high = chars.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        part.textContent = chars.slice(start, mid).join('')
        if (overflow()) high = mid - 1
        else low = mid
      }
      part.textContent = chars.slice(start, low).join('')
      start = low
      if (start === chars.length) break
      nextPage()
      part = text.cloneNode(false)
      part.textContent = chars.slice(start).join('')
      area.append(part)
    }
  }
  nextPage()
  for (const element of source.children) {
    if (element.tagName !== 'SECTION') {
      place(element.cloneNode(true))
      continue
    }
    let block = document.createElement('section')
    block.append(element.querySelector('h2').cloneNode(true))
    const table = element.querySelector('table')
    if (table) {
      block.append(table.cloneNode(true))
      place(block)
      continue
    }
    for (const field of element.querySelectorAll('.proof-field')) {
      block.append(field.querySelector('b').cloneNode(true))
      for (const paragraph of field.querySelectorAll('p')) {
        block.append(paragraph.cloneNode(true))
        place(block)
        block = document.createElement('div')
      }
    }
  }
  // 前後がそれぞれ収まる場合は節の境目で改ページする。
  if (proof.childElementCount === 2) {
    const first = proof.firstChild.firstChild
    const market = Array.from(first.children).find(
      (el) => el.querySelector('h2 span')?.textContent === '04',
    )
    if (market) {
      const tail = Array.from(first.children).slice(Array.from(first.children).indexOf(market))
      area.prepend(...tail)
      if (overflow()) first.append(...tail)
      else
        source.querySelectorAll('h2').forEach((h) => {
          if (h.querySelector('span').textContent === '04') h.dataset.startPage = 'true'
        })
    }
  }
}
