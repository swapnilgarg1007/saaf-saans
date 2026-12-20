# Turns on the family's morning email with direct AWS calls, for when `sam deploy` can't run.
# It does what MorningTopic, the /family paths and the 5:30 AM schedule do in template.yaml, and uploads the code in src.
# Run from the backend folder:   .\setup_mail.ps1        Safe to run again.
param(
  [string]$Api = "zys9vstxk6",
  [string]$Region = "ap-southeast-2",
  [string]$Site = "https://main.d2lukrq7qaq2tq.amplifyapp.com"
)

function Check($step) {
  if ($LASTEXITCODE -ne 0) { Write-Host "STOPPED at: $step. Copy the red text above."; exit 1 }
  Write-Host "OK  $step"
}

$temp = [IO.Path]::GetTempPath()
function Save-Json($name, $value) {
  $path = Join-Path $temp $name
  [IO.File]::WriteAllText($path, (ConvertTo-Json $value -Depth 8))   # no byte-order mark, which the AWS CLI can't read
  return $path
}

if (-not (Test-Path "src/family.py")) { Write-Host "STOPPED: src\family.py isn't here. Open the backend folder and run git pull first."; exit 1 }

$fn = aws lambda list-functions --region $Region --query "Functions[?starts_with(FunctionName, 'saaf-saans-PlannerFunction')].FunctionName | [0]" --output text
Check "find the Lambda ($fn)"
if (-not $fn -or $fn -eq "None") { Write-Host "STOPPED: no Lambda called saaf-saans-PlannerFunction in $Region."; exit 1 }
$account = aws sts get-caller-identity --query Account --output text
Check "find the account"
$fnArn = aws lambda get-function-configuration --function-name $fn --region $Region --query FunctionArn --output text
Check "read the Lambda"
$vars = aws lambda get-function-configuration --function-name $fn --region $Region --query "Environment.Variables" --output json | Out-String | ConvertFrom-Json
Check "read its settings"
$table = $vars.TABLE_NAME
if (-not $table) { Write-Host "STOPPED: the Lambda has no TABLE_NAME setting. Nothing was changed."; exit 1 }

# A copy of the code and settings as they are now, in case we want to go back.
$before = aws lambda publish-version --function-name $fn --description "before the morning email" --region $Region --query Version --output text
Check "keep a copy of what's live now (version $before)"

# 1. The topic that sends the emails. Asking again returns the same one.
$topic = aws sns create-topic --name saaf-saans-morning --region $Region --query TopicArn --output text
Check "create the email topic"
aws sns set-topic-attributes --topic-arn $topic --attribute-name DisplayName --attribute-value "Saaf Saans" --region $Region
Check "name the sender"

# 2. Let the Lambda send emails and keep the family list.
$role = aws lambda get-function-configuration --function-name $fn --region $Region --query Role --output text
Check "find the Lambda's role"
$role = $role.Split("/")[-1]
$policy = Save-Json "saaf-mail-policy.json" @{
  Version = "2012-10-17"
  Statement = @(
    @{ Effect = "Allow"; Action = @("sns:Subscribe", "sns:Publish"); Resource = $topic },
    @{ Effect = "Allow"; Action = @("sns:Unsubscribe", "sns:GetSubscriptionAttributes"); Resource = "*" },
    @{ Effect = "Allow"; Action = @("dynamodb:GetItem", "dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem", "dynamodb:Scan"); Resource = "arn:aws:dynamodb:${Region}:${account}:table/$table" }
  )
}
aws iam put-role-policy --role-name $role --policy-name SaafSaansMail --policy-document "file://$policy"
Check "let the Lambda send emails"

# 3. The code in src. The libraries are in a layer and don't change.
$zip = Join-Path $temp "saaf-saans-code.zip"
python -c "import os, sys, zipfile; z = zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED); [z.write(os.path.join(d, f), os.path.relpath(os.path.join(d, f), 'src')) for d, _, fs in os.walk('src') if '__pycache__' not in d for f in fs]; z.close()" $zip
Check "pack the code"
aws lambda update-function-code --function-name $fn --zip-file "fileb://$zip" --region $Region --query LastModified --output text
Check "upload the code"
aws lambda wait function-updated --function-name $fn --region $Region
Check "wait for the code"

# 4. Two new settings. Every one that's already there stays.
$vars | Add-Member -Force -NotePropertyName MORNING_TOPIC -NotePropertyValue $topic
$vars | Add-Member -Force -NotePropertyName SITE_URL -NotePropertyValue $Site
$settings = Save-Json "saaf-mail-settings.json" @{ Variables = $vars }
aws lambda update-function-configuration --function-name $fn --environment "file://$settings" --region $Region --query LastModified --output text
$saved = $LASTEXITCODE
Remove-Item $settings   # it holds the OpenAQ key
if ($saved -ne 0) { Write-Host "STOPPED at: save the settings. Copy the red text above."; exit 1 }
Write-Host "OK  save the settings"
aws lambda wait function-updated --function-name $fn --region $Region
Check "wait for the settings"

# 5. The four /family paths, pointing at the same Lambda as /plan.
$target = aws apigatewayv2 get-routes --api-id $Api --region $Region --query "Items[?RouteKey=='POST /plan'].Target | [0]" --output text
Check "read the /plan path"
foreach ($path in "/family", "/family/send", "/family/status", "/family/stop") {
  $route = aws apigatewayv2 get-routes --api-id $Api --region $Region --query "Items[?RouteKey=='POST $path'].RouteId | [0]" --output text
  Check "look for $path"
  if ($route -eq "None") {
    aws apigatewayv2 create-route --api-id $Api --route-key "POST $path" --target $target --region $Region --query RouteKey --output text
    Check "add $path"
  }
}
$allowed = "$(aws lambda get-policy --function-name $fn --region $Region --query Policy --output text)"
Check "read who can call the Lambda"
foreach ($rule in @(@("SaafSaansFamily", "POST/family"), @("SaafSaansFamilyAll", "POST/family/*"))) {
  $id = $rule[0]
  if (-not $allowed.Contains("`"$id`"")) {
    aws lambda add-permission --function-name $fn --statement-id $id --action lambda:InvokeFunction --principal apigateway.amazonaws.com --source-arn "arn:aws:execute-api:${Region}:${account}:${Api}/*/$($rule[1])" --region $Region --query "'allowed'" --output text
    Check "let the API call the Lambda ($($rule[1]))"
  }
}

# 6. Every day at 5:30 AM in India, which is midnight UTC.
$ruleArn = aws events put-rule --name saaf-saans-morning --schedule-expression "cron(0 0 * * ? *)" --region $Region --query RuleArn --output text
Check "set the 5:30 AM schedule"
if (-not $allowed.Contains('"SaafSaansMorning"')) {
  aws lambda add-permission --function-name $fn --statement-id SaafSaansMorning --action lambda:InvokeFunction --principal events.amazonaws.com --source-arn $ruleArn --region $Region --query "'allowed'" --output text
  Check "let the schedule call the Lambda"
}
$targets = Save-Json "saaf-mail-targets.json" @{ Rule = "saaf-saans-morning"; Targets = @(@{ Id = "morning"; Arn = $fnArn; Input = '{"morning": true}' }) }
aws events put-targets --cli-input-json "file://$targets" --region $Region --query FailedEntryCount --output text
Check "point the schedule at the Lambda"

# 7. Try it.
foreach ($try in 1..6) {
  Start-Sleep -Seconds 5
  try {
    $got = Invoke-RestMethod -Uri "https://$Api.execute-api.$Region.amazonaws.com/warm"
    if ($got.mail) { Write-Host "EMAIL IS ON. Open the site, plan a day, and tap Set it up."; exit 0 }
    Write-Host "not ready yet ($try of 6)"
  } catch { Write-Host "not ready yet ($try of 6): $($_.Exception.Message)" }
}
Write-Host "The email isn't answering. Send this window's text to Claude."
exit 1
