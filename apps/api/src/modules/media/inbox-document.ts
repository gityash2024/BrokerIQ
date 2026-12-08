import { BadRequestException } from '@nestjs/common';
import { DOMParser } from '@xmldom/xmldom';
import { unzipSync } from 'fflate';

export const INBOX_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Read only bounded document text. No macros, links, embedded objects or external viewer execute. */
export function inboxDocumentText(contentType: string, body: Buffer) {
  if (contentType.split(';')[0].trim() !== INBOX_DOCX) throw new BadRequestException('Text preview requires a Word document');
  const maxXml = 2 * 1024 * 1024;
  try {
    const files = unzipSync(body, { filter: (file) => file.name === 'word/document.xml' && file.originalSize <= maxXml });
    const xml = files['word/document.xml'];
    if (!xml || xml.length > maxXml) throw new Error('Missing or oversized document');
    const source = Buffer.from(xml).toString('utf8');
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Document declarations are not supported');
    const doc = new DOMParser({
      onError: () => {
        throw new Error('Invalid document XML');
      },
    }).parseFromString(source, 'application/xml');
    const namespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
    const paragraphs = Array.from(doc.getElementsByTagNameNS(namespace, 'p'));
    const text = paragraphs
      .map((paragraph) =>
        Array.from(paragraph.getElementsByTagNameNS(namespace, 't'))
          .map((node) => node.textContent ?? '')
          .join(''),
      )
      .join('\n');
    if (!text.trim()) throw new Error('No document text');
    return { text: text.slice(0, 250000), truncated: text.length > 250000 };
  } catch {
    // Do not include XML/document content or parser diagnostics in logs/errors.
    throw new BadRequestException('Document text preview is unavailable. Save the original file to view it.');
  }
}
