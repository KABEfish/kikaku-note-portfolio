import type { PointerEvent } from 'react'

// Keep pointer capture while the paper scrolls beneath a dragged chapter.
export function dragChapter(
  event: PointerEvent<HTMLSpanElement>,
  index: number,
  move: (to: number) => void,
) {
  if (event.button !== 0 || !event.isPrimary) return
  const grip = event.currentTarget
  const box = grip.closest('[data-record]')
  const paper = grip.closest<HTMLElement>('.paper')
  if (!box || !paper) return
  const cards = Array.from(box.querySelectorAll('fieldset'))
  if (cards.length < 2) return
  event.preventDefault()
  grip.setPointerCapture(event.pointerId)
  cards[index].classList.add('moving')
  let y = event.clientY
  let frame = 0
  function destination(clientY: number) {
    const target = cards.findIndex((card) => card.getBoundingClientRect().bottom > clientY)
    return target < 0 ? cards.length - 1 : target
  }
  const draw = () => {
    if (!grip.isConnected) return
    const pane = paper.scrollHeight > paper.clientHeight ? paper : document.scrollingElement
    const bounds = pane === paper ? paper.getBoundingClientRect() : { top: 0, bottom: innerHeight }
    if (pane && y < bounds.top + 70) pane.scrollTop -= 9
    else if (pane && y > bounds.bottom - 48) pane.scrollTop += 9
    const to = destination(y)
    cards.forEach((card, n) => {
      card.classList.toggle('insert-before', n === to && to < index)
      card.classList.toggle('insert-after', n === to && to > index)
    })
    frame = requestAnimationFrame(draw)
  }
  const track = (e: globalThis.PointerEvent) => {
    y = e.clientY
  }
  const finish = (e: globalThis.PointerEvent) => {
    cancelAnimationFrame(frame)
    for (const card of cards) card.classList.remove('moving', 'insert-before', 'insert-after')
    grip.removeEventListener('pointermove', track)
    grip.removeEventListener('pointerup', finish)
    grip.removeEventListener('lostpointercapture', finish)
    if (e.type === 'pointerup') move(destination(e.clientY))
  }
  grip.addEventListener('pointermove', track)
  grip.addEventListener('pointerup', finish)
  grip.addEventListener('lostpointercapture', finish)
  draw()
}
