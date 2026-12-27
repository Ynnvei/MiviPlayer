param([switch]$ControlOnly)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
if (!$ControlOnly) { Add-Type -AssemblyName System.Drawing }
$managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType=WindowsRuntime]
$propertiesType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType=WindowsRuntime]
$streamType = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType=WindowsRuntime]
$randomType = [Windows.Storage.Streams.IRandomAccessStream, Windows.Storage.Streams, ContentType=WindowsRuntime]
$readerType = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]
$repeatType = [Windows.Media.MediaPlaybackAutoRepeatMode, Windows.Media, ContentType=WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
function Await-Result($operation, [Type]$resultType) {
  $task = $script:asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
  if (!$task.Wait(3000)) { throw 'media-timeout' }
  return $task.Result
}
$mediaManager = Await-Result ($managerType::RequestAsync()) $managerType
$artCache = @{}
function Read-Position($session) {
  $timeline = $session.GetTimelineProperties(); $play = $session.GetPlaybackInfo()
  $position = [Math]::Max([double]0, ($timeline.Position - $timeline.StartTime).TotalSeconds)
  if ($play.PlaybackStatus.ToString() -eq 'Playing') {
    $age = [Math]::Max([double]0, ([DateTimeOffset]::UtcNow - $timeline.LastUpdatedTime).TotalSeconds)
    $position += $age * $(if ($null -ne $play.PlaybackRate) { [double]$play.PlaybackRate } else { 1 })
  }
  return $position
}
. (Join-Path $PSScriptRoot 'apple-background-seek.ps1')
function Read-Artwork($properties, $key) {
  if ($script:artCache.ContainsKey($key) -and ([DateTimeOffset]::UtcNow - $script:artCache[$key].at).TotalSeconds -lt 3) { return $script:artCache[$key].art }
  $art = @{ data = ''; width = 0; height = 0; status = 'not-provided' }
  try {
    if ($properties.Thumbnail) {
      $stream = Await-Result ($properties.Thumbnail.OpenReadAsync()) $script:streamType
      # WinRT returns an unprojected COM interface here. Invoke the declared
      # interface members instead of asking PowerShell for dynamic properties.
      $size = $script:randomType.GetProperty('Size').GetValue($stream)
      if ($size -gt 0 -and $size -lt 6291456) {
        $inputStream = $script:randomType.GetMethod('GetInputStreamAt').Invoke($stream, @([uint64]0))
        $reader = $script:readerType.GetConstructors()[0].Invoke(@($inputStream))
        $length = Await-Result ($reader.LoadAsync([uint32]$size)) ([uint32])
        $bytes = New-Object byte[] $length
        $reader.ReadBytes($bytes)
        $memory = New-Object System.IO.MemoryStream(,$bytes)
        $image = [System.Drawing.Image]::FromStream($memory)
        $mime = if ($image.RawFormat.Equals([System.Drawing.Imaging.ImageFormat]::Png)) { 'image/png' } else { 'image/jpeg' }
        $art = @{ data = ('data:' + $mime + ';base64,' + [Convert]::ToBase64String($bytes)); width = $image.Width; height = $image.Height; status = 'ready' }
        $image.Dispose(); $memory.Dispose()
        try { [System.IDisposable].GetMethod('Dispose').Invoke($reader, @()) } catch {}
      }
      try { [System.IDisposable].GetMethod('Dispose').Invoke($stream, @()) } catch {}
    }
  } catch { if (!$art.data) { $art.status = 'read-failed' } }
  if ($script:artCache.Count -gt 30) { $script:artCache.Clear() }
  # A thumbnail can arrive after metadata. Never cache an empty result forever.
  if ($art.data) { $script:artCache[$key] = @{ art = $art; at = [DateTimeOffset]::UtcNow } }
  return $art
}
while ($null -ne ($line = [Console]::ReadLine())) {
  $request = $null
  try {
    $request = $line | ConvertFrom-Json
    $nativeSessions = @($mediaManager.GetSessions())
    if ($request.action -eq 'control') {
      $target = $null
      foreach ($item in $nativeSessions) { if ($item.SourceAppUserModelId -eq $request.source) { $target = $item; break } }
      if (!$target) { throw 'source-closed' }
      $result = $false
      switch ($request.operation) {
        'play' { $result = Await-Result ($target.TryPlayAsync()) ([bool]) }
        'pause' { $result = Await-Result ($target.TryPauseAsync()) ([bool]) }
        'next' { $result = Await-Result ($target.TrySkipNextAsync()) ([bool]) }
        'previous' { $result = Await-Result ($target.TrySkipPreviousAsync()) ([bool]) }
        'seek' {
          if ($request.title) { $activeProperties = Await-Result ($target.TryGetMediaPropertiesAsync()) $propertiesType; if ($activeProperties.Title -ne $request.title) { throw 'track-changed' } }
          if ($target.SourceAppUserModelId -match 'Apple.*Music') { $result = Seek-AppleMusic $target ([double]$request.value) $request }
          else { $start = $target.GetTimelineProperties().StartTime.Ticks; $ticks = $start + [long]([double]$request.value * 10000000); $result = Await-Result ($target.TryChangePlaybackPositionAsync($ticks)) ([bool]) }
        }
        'shuffle' { $result = Await-Result ($target.TryChangeShuffleActiveAsync([bool]$request.value)) ([bool]) }
        'repeat' { $mode = if ($request.value -eq 1) { 'List' } elseif ($request.value -eq 2) { 'Track' } else { 'None' }; $result = Await-Result ($target.TryChangeAutoRepeatModeAsync([Enum]::Parse($repeatType,$mode))) ([bool]) }
        default { throw 'unsupported-control' }
      }
      $response = @{ id = $request.id; ok = [bool]$result }
      if ($request.operation -eq 'seek') {
        $observed = Read-Position $target
        $response.confirmed = [bool]$result -and [Math]::Abs($observed - [double]$request.value) -le 1.5
        if ($response.confirmed) { $response.position = $observed } else { $response.pending = [bool]$result }
      }
    } else {
      $rows = @()
      foreach ($item in $nativeSessions) {
        try {
          $props = Await-Result ($item.TryGetMediaPropertiesAsync()) $propertiesType
          $play = $item.GetPlaybackInfo(); $timeline = $item.GetTimelineProperties()
          $capturedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
          $duration = [Math]::Max([double]0, ($timeline.EndTime - $timeline.StartTime).TotalSeconds)
          $position = [Math]::Max([double]0, ($timeline.Position - $timeline.StartTime).TotalSeconds)
          if ($duration -gt 0 -and $play.PlaybackStatus.ToString() -eq 'Playing') { $position += [Math]::Max([double]0, ([DateTimeOffset]::UtcNow - $timeline.LastUpdatedTime).TotalSeconds) * $(if ($null -ne $play.PlaybackRate) { [double]$play.PlaybackRate } else { 1 }) }
          if ($duration -gt 0) { $position = [Math]::Min([double]$position,[double]$duration) }
          $appId = $item.SourceAppUserModelId
          $key = $appId + '|' + $props.Title + '|' + $props.Artist + '|' + $props.AlbumTitle + '|' + $duration
          $repeatMode = if ($null -eq $play.AutoRepeatMode) { 'None' } else { $play.AutoRepeatMode.ToString() }
          $cover = Read-Artwork $props $key
          $rows += @{ id = $appId; title = $props.Title; artist = $props.Artist; album = $props.AlbumTitle; status = $play.PlaybackStatus.ToString(); position = $position; duration = $duration; capturedAt = $capturedAt; rate = $(if ($null -ne $play.PlaybackRate) { [double]$play.PlaybackRate } else { 1 }); artwork = $cover.data; artworkWidth = $cover.width; artworkHeight = $cover.height; artworkStatus = $cover.status; shuffle = $play.IsShuffleActive -eq $true; repeat = $repeatMode; canSeek = $play.Controls.IsPlaybackPositionEnabled }
        } catch {}
      }
      $current = $mediaManager.GetCurrentSession()
      $response = @{ id = $request.id; sessions = @($rows); current = $(if ($current) { $current.SourceAppUserModelId } else { '' }) }
    }
    [Console]::Out.WriteLine(($response | ConvertTo-Json -Depth 5 -Compress))
  } catch { [Console]::Out.WriteLine((@{ id = $request.id; error = 'system-media-unavailable' } | ConvertTo-Json -Compress)) }
}
