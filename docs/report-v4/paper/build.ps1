$ErrorActionPreference='Stop'
Push-Location $PSScriptRoot
try{
 $params=@('--keep-logs','--keep-intermediates','-p')
 if(Test-Path ../qa/bundle/SHA256SUM){$params+=@('-b','../qa/bundle')}
 & tectonic @params main.tex *> compile.txt
 if($LASTEXITCODE -ne 0){Get-Content compile.txt -Tail 20; throw 'LaTeX failed'}
 Select-String -Path main.log -Pattern 'pages,|LaTeX Error|Overfull|undefined|Missing character|LaTeX Warning' | ForEach-Object Line
 Copy-Item main.pdf ../AIRFORM_Final_Report_v4.pdf -Force
}finally{Pop-Location}
