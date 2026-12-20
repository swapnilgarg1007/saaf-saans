# Turns on the walking and jogging map with direct AWS calls, for when `sam deploy` can't run.
# It does what MapKey, the geo permissions and the /route path do in template.yaml.
# Run from the backend folder:   .\setup_map.ps1        Safe to run again.
param(
  [string]$Api = "zys9vstxk6",
  [string]$Region = "ap-southeast-2",
  [string]$Site = "https://main.d2lukrq7qaq2tq.amplifyapp.com"
)
$KeyName = "saaf-saans-map"

function Check($step) {
  if ($LASTEXITCODE -ne 0) { Write-Host "STOPPED at: $step. Copy the red text above."; exit 1 }
  Write-Host "OK  $step"
}

function Save-Json($name, $text) {
  $path = Join-Path $env:TEMP $name
  [IO.File]::WriteAllText($path, $text)   # no byte-order mark, which the AWS CLI can't read
  return "file://$path"
}

$fn = aws lambda list-functions --region $Region --query "Functions[?starts_with(FunctionName, 'saaf-saans-PlannerFunction')].FunctionName | [0]" --output text
Check "find the Lambda ($fn)"
$account = aws sts get-caller-identity --query Account --output text
Check "find the account"

# 1. A key the browser uses to draw the map. It can only read map tiles, and only on our site.
$existing = aws location list-keys --region $Region --query "Entries[?KeyName=='$KeyName'].KeyName | [0]" --output text
Check "look for the map key"
if ($existing -ne $KeyName) {
  $rules = Save-Json "map-key.json" "{""AllowActions"":[""geo-maps:GetTile""],""AllowResources"":[""arn:aws:geo-maps:${Region}::provider/default""],""AllowReferers"":[""$Site/*"",""http://localhost:5173/*""]}"
  aws location create-key --key-name $KeyName --no-expiry --restrictions $rules --region $Region --query KeyName --output text
  Check "create the map key"
}

# 2. Let the Lambda find parks, trace loops and read that key.
$role = aws lambda get-function-configuration --function-name $fn --region $Region --query Role --output text
Check "find the Lambda's role"
$role = $role.Split("/")[-1]
$policy = Save-Json "map-policy.json" "{""Version"":""2012-10-17"",""Statement"":[{""Effect"":""Allow"",""Action"":""geo-places:SearchNearby"",""Resource"":""arn:aws:geo-places:${Region}::provider/default""},{""Effect"":""Allow"",""Action"":""geo-routes:CalculateRoutes"",""Resource"":""arn:aws:geo-routes:${Region}::provider/default""},{""Effect"":""Allow"",""Action"":""geo:DescribeKey"",""Resource"":""arn:aws:geo:${Region}:${account}:api-key/$KeyName""}]}"
aws iam put-role-policy --role-name $role --policy-name SaafSaansMap --policy-document $policy
Check "let the Lambda use Amazon Location"

# 3. The /route path, pointing at the same Lambda as /plan.
$route = aws apigatewayv2 get-routes --api-id $Api --region $Region --query "Items[?RouteKey=='POST /route'].RouteId | [0]" --output text
Check "look for the /route path"
if ($route -eq "None") {
  $target = aws apigatewayv2 get-routes --api-id $Api --region $Region --query "Items[?RouteKey=='POST /plan'].Target | [0]" --output text
  Check "read the /plan path"
  aws apigatewayv2 create-route --api-id $Api --route-key "POST /route" --target $target --region $Region --query RouteKey --output text
  Check "add the /route path"
}
$policyText = aws lambda get-policy --function-name $fn --region $Region --query Policy --output text
if ("$policyText" -notlike "*SaafSaansRoute*") {
  aws lambda add-permission --function-name $fn --statement-id SaafSaansRoute --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:${Region}:${account}:${Api}/*/POST/route" --region $Region --query "'allowed'" --output text
  Check "let the API call the Lambda"
}

# 4. Try it. New permissions can take a little while to reach the Lambda.
$ask = '{"lat":28.6139,"lon":77.209,"mode":"walk","minutes":30,"slow":false}'
foreach ($try in 1..6) {
  Start-Sleep -Seconds 10
  try {
    $got = Invoke-RestMethod -Method Post -Uri "https://$Api.execute-api.$Region.amazonaws.com/route" -ContentType "application/json" -Body $ask
    Write-Host "MAP WORKS: $($got.routes[0].name), $($got.routes[0].distance_m) m"
    exit 0
  } catch { Write-Host "not ready yet ($try of 6): $($_.Exception.Message)" }
}
Write-Host "The map isn't answering. Send this window's text to Claude."
exit 1
