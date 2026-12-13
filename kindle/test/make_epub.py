"""Builds a small EPUB with the things that make CFIs and KOReader xpointers differ:
entities, white space and line breaks inside paragraphs, comments, nested inline elements,
indented block markup, same-named siblings, a non-XHTML-looking spine item order."""
import sys, zipfile

container = '''<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>'''

opf = '''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="id">feeder-test-book</dc:identifier>
    <dc:title>Feeder Test Book</dc:title><dc:language>en</dc:language>
    <dc:creator>Test Author</dc:creator>
    <meta property="dcterms:modified">2026-12-13T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="c1" href="text/ch%201.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="text/ch3.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine>
    <itemref idref="c1"/>
    <itemref idref="c2"/>
    <itemref idref="c3"/>
  </spine>
</package>'''

nav = '''<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Nav</title></head>
<body><nav epub:type="toc"><ol><li><a href="text/ch%201.xhtml">One</a></li><li><a href="text/ch2.xhtml">Two</a></li><li><a href="text/ch3.xhtml">Three</a></li></ol></nav></body></html>'''

def chapter(title, body):
    return f'''<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <title>{title}</title>
  <style>p {{ margin: 0 }}</style>
</head>
<body>
{body}
</body>
</html>'''

lorem = ("It was a bright cold day in April, and the clocks were striking thirteen. "
         "Winston smiled, nuzzling his chin into his breast in an effort to escape the vile wind. ")

ch1 = chapter("One", f'''  <h1>Chapter   One</h1>
  <p>First paragraph with &amp; entities &lt;like&gt; these &#8212; and&#160;a no-break space.</p>
  <p>
    A paragraph that starts on a new line,
    wraps   over several
    lines with    runs of spaces.
  </p>
  <p>Text with <em>emphasis</em> and <strong>strong <em>nested</em> words</strong> then more text.</p>
  <p>Before a comment <!-- a comment --> and after it.</p>
  <div class="box">
    <p>Inside a div, first.</p>
    <p>Inside a div, second with <a href="#x">a link</a>.</p>
  </div>
''' + "\n".join(f"  <p>{i}. {lorem * 3}</p>" for i in range(1, 30)))

ch2 = chapter("Two", '''  <section>
    <h2>Two</h2>
    <div><div><p>Deep <span>inside <i>three</i> levels</span> of divs.</p></div></div>
    <blockquote><p>A quotation “with curly quotes” and an emoji 😀 in the middle.</p></blockquote>
    <ul>
      <li>One item</li>
      <li>Two <b>items</b></li>
    </ul>
''' + "\n".join(f"    <p>Para {i}: {lorem * 4}</p>" for i in range(1, 40)) + '''
  </section>''')

ch3 = chapter("Three", "\n".join(f"<p>Three {i}. {lorem * 2}</p>" for i in range(1, 60)))

with zipfile.ZipFile(sys.argv[1], "w") as z:
    z.writestr(zipfile.ZipInfo("mimetype"), "application/epub+zip", compress_type=zipfile.ZIP_STORED)
    z.writestr("META-INF/container.xml", container)
    z.writestr("OEBPS/content.opf", opf)
    z.writestr("OEBPS/nav.xhtml", nav)
    z.writestr("OEBPS/text/ch 1.xhtml", ch1)
    z.writestr("OEBPS/text/ch2.xhtml", ch2)
    z.writestr("OEBPS/text/ch3.xhtml", ch3)
