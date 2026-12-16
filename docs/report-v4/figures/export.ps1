param([string]$Deck='AIRFORM_Figures_v4.pptx')
$ErrorActionPreference='Stop'
Push-Location (Split-Path $PSScriptRoot)
try{
New-Item -ItemType Directory -Force qa,paper/fig | Out-Null
$app=New-Object -ComObject PowerPoint.Application
$source=(Resolve-Path -LiteralPath $Deck).Path
$deckObj=$app.Presentations.Open($source,-1,0,0)
try{
 $bounds=foreach($page in $deckObj.Slides){
   foreach($obj in $page.Shapes){
     if($obj.HasTextFrame -and $obj.TextFrame.HasText){
       $range=$obj.TextFrame.TextRange
       if($range.BoundWidth -gt $obj.Width+2 -or $range.BoundHeight -gt $obj.Height+3){
         [pscustomobject]@{page=$page.SlideIndex;text=$range.Text;w=$obj.Width;h=$obj.Height;actualW=$range.BoundWidth;actualH=$range.BoundHeight}
       }
     }
   }
 }
 $bounds | Export-Csv -Encoding UTF8 qa/spill.csv
 $deckObj.SaveAs((Join-Path $PWD 'figures/plates.pdf'),32)
 "PowerPoint $($app.Version), $($deckObj.Slides.Count) slides"
}finally{
 $deckObj.Close()
 [void][Runtime.InteropServices.Marshal]::ReleaseComObject($deckObj)
 [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
python figures/split.py
if($LASTEXITCODE -ne 0){throw 'Failed to split the exported plates'}
}finally{Pop-Location}
