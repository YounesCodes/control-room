if (!$env:NO_COLOR -and "$function:prompt" -like '*"PS $($executionContext.SessionState.Path.CurrentLocation)$(*') {
    $global:ControlRoomPlainPrompt = $function:prompt
    function global:prompt { [char]27 + '[32m' + "$(& $global:ControlRoomPlainPrompt)".TrimEnd() + [char]27 + '[0m ' }
}
