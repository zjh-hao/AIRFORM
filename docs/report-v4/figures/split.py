import pymupdf as f,json
from pathlib import Path
home=Path(__file__).resolve().parents[1]
src=f.open(home/'figures/plates.pdf')
bounds=json.loads((home/'figures/bounds.json').read_text())
assert len(src)==len(bounds)
for n,(pg,(x,y,w,h)) in enumerate(zip(src,bounds),1):
    r=f.Rect(x,y,x+w,y+h)*f.Matrix(pg.rect.width/1240,pg.rect.height/720)
    out=f.open();page=out.new_page(width=r.width,height=r.height)
    page.show_pdf_page(page.rect,src,n-1,clip=r)
    assert page.get_text().strip()
    out.save(home/f'paper/fig/f{n:02d}.pdf',garbage=4,deflate=True)
    page.get_pixmap().save(home/f'figures/f{n:02d}.png')
    pg.get_pixmap(matrix=f.Matrix(.52,.52)).save(home/f'qa/slide{n:02d}.png')
