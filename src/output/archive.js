// オフラインでもWordを出力できるよう、OOXMLの各ファイルを無圧縮で格納する。
export function wordArchive(parts) {
  const enc = new TextEncoder(),
    body = [],
    directory = []
  const u16 = (n) => [n & 255, (n >>> 8) & 255],
    u32 = (n) => [...u16(n), ...u16(n >>> 16)]
  let offset = 0,
    size = 0
  for (const [name, xml] of Object.entries(parts)) {
    const path = enc.encode(name),
      bytes = enc.encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml)
    let crc = -1
    for (const byte of bytes) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    const meta = [
      20,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      33,
      0,
      ...u32(~crc),
      ...u32(bytes.length),
      ...u32(bytes.length),
      ...u16(path.length),
      0,
      0,
    ]
    const header = new Uint8Array([80, 75, 3, 4, ...meta, ...path])
    const entry = new Uint8Array([
      80,
      75,
      1,
      2,
      20,
      0,
      ...meta,
      ...Array(10).fill(0),
      ...u32(offset),
      ...path,
    ])
    body.push(header, bytes)
    directory.push(entry)
    offset += header.length + bytes.length
    size += entry.length
  }
  const end = new Uint8Array([
    80,
    75,
    5,
    6,
    0,
    0,
    0,
    0,
    ...u16(directory.length),
    ...u16(directory.length),
    ...u32(size),
    ...u32(offset),
    0,
    0,
  ])
  return new Blob([...body, ...directory, end], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  })
}
