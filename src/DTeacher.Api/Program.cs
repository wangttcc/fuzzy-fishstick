using DTeacher.Api;

var app = await DTeacherHostFactory.BuildAndInitializeAsync(args);
await app.RunAsync();
