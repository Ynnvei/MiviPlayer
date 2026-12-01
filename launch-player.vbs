Option Explicit
Dim files, shell, folder, manifest, reader, filename, executable
Set files = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
folder = files.GetParentFolderName(WScript.ScriptFullName)
manifest = files.BuildPath(folder, "release\current-release.txt")
If Not files.FileExists(manifest) Then
  MsgBox "No completed release is available.", 48, "MiviPlayer"
  WScript.Quit 1
End If
Set reader = files.OpenTextFile(manifest, 1)
filename = Trim(reader.ReadLine)
reader.Close
If files.GetFileName(filename) <> filename Then WScript.Quit 1
executable = files.BuildPath(files.BuildPath(folder, "release"), filename)
If Not files.FileExists(executable) Then
  MsgBox "The current release was moved or deleted.", 48, "MiviPlayer"
  WScript.Quit 1
End If
shell.CurrentDirectory = folder
shell.Run Chr(34) & executable & Chr(34), 1, False
