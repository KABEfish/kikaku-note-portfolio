import { wordArchive } from './archive.js'
import { exportName } from './format.js'

const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

// ページ番号や分割後の見出しが重複しないよう、改ページ情報を付けた元の原稿を読む。
export function exportWord(proposal, source) {
  const paragraph = (text, size = 21, bold = false, keep = false, shade = false) => {
    const safe = esc(text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')).replace(
      /\r?\n/g,
      '</w:t><w:br/><w:t xml:space="preserve">',
    )
    return (
      '<w:p><w:pPr><w:keepLines/>' +
      (keep ? '<w:keepNext/>' : '') +
      (shade ? '<w:shd w:fill="E5F1EB"/>' : '') +
      '<w:spacing w:before="' +
      (shade ? 140 : 0) +
      '" w:after="48" w:line="' +
      Math.max(250, size * 14) +
      '" w:lineRule="exact"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Yu Gothic" w:eastAsia="Yu Gothic"/>' +
      (bold ? '<w:b/><w:color w:val="14523F"/>' : '') +
      '<w:sz w:val="' +
      size +
      '"/></w:rPr><w:t xml:space="preserve">' +
      safe +
      '</w:t></w:r></w:p>'
    )
  }
  let body = ''
  for (const el of source.children) {
    if (el.tagName !== 'SECTION') {
      const heading = el.tagName === 'H1'
      body += paragraph(
        el.textContent,
        heading ? 40 : el.tagName === 'HEADER' ? 18 : 23,
        heading || el.classList.contains('catch'),
        true,
      )
      continue
    }
    const heading = el.querySelector('h2')
    if (heading.dataset.startPage)
      body +=
        '<w:p><w:pPr><w:pageBreakBefore/><w:spacing w:line="20" w:lineRule="exact"/></w:pPr></w:p>'
    body += paragraph(heading.textContent.replace(/^(\d+)/, '$1　'), 24, true, true, true)
    const table = el.querySelector('table')
    if (table) {
      const widths = [1800, 3188, 1800, 3188]
      body +=
        '<w:tbl><w:tblPr><w:tblW w:w="9976" w:type="dxa"/><w:tblBorders>' +
        ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
          .map((side) => '<w:' + side + ' w:val="single" w:sz="4" w:color="C4D6CF"/>')
          .join('') +
        '</w:tblBorders></w:tblPr><w:tblGrid>' +
        widths.map((w) => '<w:gridCol w:w="' + w + '"/>').join('') +
        '</w:tblGrid>'
      for (const row of table.rows) {
        body +=
          '<w:tr><w:trPr><w:cantSplit/></w:trPr>' +
          Array.from(
            row.cells,
            (cell, i) =>
              '<w:tc><w:tcPr><w:tcW w:w="' +
              widths[i] +
              '" w:type="dxa"/>' +
              (i % 2 ? '' : '<w:shd w:fill="EFF5F2"/>') +
              '</w:tcPr>' +
              paragraph(cell.textContent, 18, i % 2 === 0) +
              '</w:tc>',
          ).join('') +
          '</w:tr>'
      }
      body += '</w:tbl>'
    }
    for (const field of el.querySelectorAll('.proof-field')) {
      body += paragraph(field.querySelector('b').textContent, 21, true, true)
      for (const part of field.querySelectorAll('p')) body += paragraph(part.textContent)
    }
  }
  const file = wordArchive({
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/footer.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>',
    '_rels/.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels':
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="footer" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer.xml"/></Relationships>',
    'word/footer.xml':
      '<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:fldSimple w:instr="PAGE"/></w:p></w:ftr>',
    'word/document.xml':
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      body +
      '<w:sectPr><w:footerReference xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" w:type="default" r:id="footer"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="964" w:bottom="964" w:left="964" w:right="964" w:header="450" w:footer="450" w:gutter="0"/></w:sectPr></w:body></w:document>',
  })
  const downloadLink = document.createElement('a')
  downloadLink.href = URL.createObjectURL(file)
  downloadLink.download = exportName(proposal) + '.docx'
  document.body.append(downloadLink)
  downloadLink.click()
  downloadLink.remove()
  setTimeout(() => URL.revokeObjectURL(downloadLink.href), 30000)
}
