// Input must already have passed the response schema.
export function planDrafts(reply, before, latest, allowed) {
  const seen = new Set(),
    updates = [],
    skippedKeys = []
  const nonempty = (v) => typeof v === 'string' && v.trim().length > 0
  for (const { key, value } of reply.drafts) {
    if (!allowed.includes(key) || seen.has(key)) throw Error('invalid key')
    seen.add(key)
    if (key === 'chapters') {
      if (
        !Array.isArray(value) ||
        !value.length ||
        !value.every((c, i) => c.number === i + 1 && nonempty(c.title) && nonempty(c.content))
      )
        throw Error('invalid chapters')
    } else if (!nonempty(value)) throw Error('empty draft')
    const expectedRevision = before[key]?.revision ?? 0
    if (
      (latest[key]?.revision ?? 0) !== expectedRevision ||
      before[key]?.editedBy === 'user' ||
      latest[key]?.editedBy === 'user'
    )
      skippedKeys.push(key)
    else updates.push({ key, value, expectedRevision })
  }
  return { updates, skippedKeys }
}
