import { BadRequestException } from '@nestjs/common';
import { zipSync, strToU8 } from 'fflate';
import { INBOX_DOCX, inboxDocumentText } from './inbox-document';

describe('private Word text preview', () => {
  const pack = (xml: string) => Buffer.from(zipSync({ 'word/document.xml': strToU8(xml) }));
  const document = (text: string) =>
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p><w:p><w:r><w:t>Second paragraph</w:t></w:r></w:p></w:body></w:document>`;
  it('preserves Unicode paragraphs and returns escaped script text as literal text', () => {
    const original = pack(document('Private &amp; सुरक्षित &lt;script&gt;'));
    const before = Buffer.from(original);
    expect(inboxDocumentText(INBOX_DOCX, original)).toEqual({ text: 'Private & सुरक्षित <script>\nSecond paragraph', truncated: false });
    expect(original.equals(before)).toBe(true);
  });
  it('rejects oversized XML before inflation, malformed ZIP and XML entities', () => {
    for (const bytes of [
      pack(document('x'.repeat(2 * 1024 * 1024))),
      Buffer.from('not a zip'),
      pack('<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]>' + document('&x;')),
    ]) {
      expect(() => inboxDocumentText(INBOX_DOCX, bytes)).toThrow(BadRequestException);
    }
    expect(() => inboxDocumentText('text/html', Buffer.from('html'))).toThrow(BadRequestException);
  });
});
