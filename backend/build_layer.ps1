# Builds the Lambda dependency layer (Linux, Python 3.12) from Windows.
# Run from the backend folder before `sam build`:   .\build_layer.ps1
$ErrorActionPreference = "Stop"
if (Test-Path layer) { Remove-Item -Recurse -Force layer }
python -m pip install --no-deps --only-binary=:all: `
  --platform manylinux2014_x86_64 --platform manylinux_2_17_x86_64 --platform manylinux_2_28_x86_64 `
  --python-version 3.12 --implementation cp `
  --target layer\python -r requirements-lambda.txt
Write-Host "Layer ready in backend\layer (Linux packages for Lambda)."
