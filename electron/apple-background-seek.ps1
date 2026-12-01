# Only the background media-session API is allowed. Apple's UI Automation
# provider activates its window even for Invoke(), so it is not used here.
function Test-BackgroundSeek($session, [double]$seconds, [string]$title) {
  $started = [DateTimeOffset]::UtcNow
  for ($attempt = 0; $attempt -lt 15; $attempt++) {
    Start-Sleep -Milliseconds 80
    $properties = Await-Result ($session.TryGetMediaPropertiesAsync()) $script:propertiesType
    if ($title -and $properties.Title -ne $title) { return $false }
    $elapsed = ([DateTimeOffset]::UtcNow - $started).TotalSeconds
    $playing = $session.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
    $expected = $seconds + $(if ($playing) { $elapsed } else { 0 })
    if ([Math]::Abs((Read-Position $session) - $expected) -le 1.5) { return $true }
  }
  return $false
}
function Restore-BackgroundPlayback($session, [bool]$wasPlaying) {
  $playing = $session.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
  if ($wasPlaying -and !$playing) { [void](Await-Result ($session.TryPlayAsync()) ([bool])) }
  elseif (!$wasPlaying -and $playing) { [void](Await-Result ($session.TryPauseAsync()) ([bool])) }
}
function Seek-AppleMusic($session, [double]$seconds, $request) {
  $wasPlaying = $session.GetPlaybackInfo().PlaybackStatus.ToString() -eq 'Playing'
  # Some versions implement SMTC seek; others merely acknowledge it. Verify it
  # and report failure if no background command exists. Never activate a window.
  $properties = Await-Result ($session.TryGetMediaPropertiesAsync()) $script:propertiesType
  if ($request.title -and $properties.Title -ne $request.title) { return $false }
  $ticks = $session.GetTimelineProperties().StartTime.Ticks + [long]($seconds * 10000000)
  $accepted = Await-Result ($session.TryChangePlaybackPositionAsync($ticks)) ([bool])
  $confirmed = $accepted -and (Test-BackgroundSeek $session $seconds $request.title)
  if ($confirmed) { Restore-BackgroundPlayback $session $wasPlaying }
  return $confirmed
}
