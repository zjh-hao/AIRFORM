# AIRFORM Final Report V4

The manuscript uses XeTeX with Times New Roman, Arial and Consolas. The `fig` directory contains the 13 cropped PDF figures in paper order. They are sufficient for a complete build.

## Build with Tectonic

From the directory containing `paper`, run the following command in PowerShell with Tectonic on the executable path.

```powershell
.\paper\build.ps1
```

Tectonic runs BibTeX and repeats the required passes. The script uses the local `qa/bundle` when available. Otherwise Tectonic uses its normal package cache and may download missing TeX packages. Outputs are `paper/main.pdf` and `AIRFORM_Final_Report_v4.pdf`.

## Build with TeX Live

From the `paper` directory, run these commands with XeLaTeX and BibTeX installed.

```text
xelatex main.tex
bibtex main
xelatex main.tex
xelatex main.tex
```

The source archive includes `references.bib` and the generated `main.bbl`. TeX distributions and font versions can affect line breaks.

## Edit the illustrations

In the full project folder, slide numbers in the separate PowerPoint file match figure numbers. After saving a slide edit, run `.\figures\export.ps1` from the project folder on Windows with PowerPoint, Python and PyMuPDF installed. The crop rectangles in `figures/bounds.json` use the original 1240 by 720 layout. Adjust the relevant rectangle if an edit changes the figure bounds. Rebuild the paper after exporting. The source archive already includes the exported figures.
