using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DTeacher.Infrastructure.Persistence.Migrations
{
    /// <inheritdoc />
    public partial class InitialCreate : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "APP_SETTINGS",
                columns: table => new
                {
                    Key = table.Column<string>(type: "TEXT", maxLength: 128, nullable: false),
                    ValueJson = table.Column<string>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_APP_SETTINGS", x => x.Key);
                });

            migrationBuilder.CreateTable(
                name: "DECKS",
                columns: table => new
                {
                    Id = table.Column<string>(type: "TEXT", nullable: false),
                    Name = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
                    Description = table.Column<string>(type: "TEXT", nullable: false),
                    ModuleType = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    DailyNewLimit = table.Column<int>(type: "INTEGER", nullable: false),
                    TargetRetention = table.Column<double>(type: "REAL", nullable: false),
                    CreatedAt = table.Column<string>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DECKS", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "STUDY_SESSIONS",
                columns: table => new
                {
                    Id = table.Column<string>(type: "TEXT", nullable: false),
                    Mode = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
                    DeckId = table.Column<string>(type: "TEXT", nullable: true),
                    FilterJson = table.Column<string>(type: "TEXT", nullable: false),
                    QueueJson = table.Column<string>(type: "TEXT", nullable: false),
                    TotalCount = table.Column<int>(type: "INTEGER", nullable: false),
                    CompletedCount = table.Column<int>(type: "INTEGER", nullable: false),
                    StartedAt = table.Column<string>(type: "TEXT", nullable: false),
                    FinishedAt = table.Column<string>(type: "TEXT", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_STUDY_SESSIONS", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "KNOWLEDGE_ITEMS",
                columns: table => new
                {
                    Id = table.Column<string>(type: "TEXT", nullable: false),
                    DeckId = table.Column<string>(type: "TEXT", nullable: false),
                    ModuleType = table.Column<string>(type: "TEXT", maxLength: 64, nullable: false),
                    Title = table.Column<string>(type: "TEXT", maxLength: 300, nullable: false),
                    TagsJson = table.Column<string>(type: "TEXT", nullable: false),
                    PayloadJson = table.Column<string>(type: "TEXT", nullable: false),
                    DifficultyHint = table.Column<int>(type: "INTEGER", nullable: false),
                    SourceRef = table.Column<string>(type: "TEXT", nullable: true),
                    CreatedAt = table.Column<string>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_KNOWLEDGE_ITEMS", x => x.Id);
                    table.ForeignKey(
                        name: "FK_KNOWLEDGE_ITEMS_DECKS_DeckId",
                        column: x => x.DeckId,
                        principalTable: "DECKS",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "MEMORY_STATES",
                columns: table => new
                {
                    ItemId = table.Column<string>(type: "TEXT", nullable: false),
                    State = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
                    Stability = table.Column<double>(type: "REAL", nullable: false),
                    Difficulty = table.Column<double>(type: "REAL", nullable: false),
                    ElapsedDays = table.Column<int>(type: "INTEGER", nullable: false),
                    ScheduledDays = table.Column<int>(type: "INTEGER", nullable: false),
                    Reps = table.Column<int>(type: "INTEGER", nullable: false),
                    Lapses = table.Column<int>(type: "INTEGER", nullable: false),
                    LastReviewAt = table.Column<string>(type: "TEXT", nullable: true),
                    DueAt = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_MEMORY_STATES", x => x.ItemId);
                    table.ForeignKey(
                        name: "FK_MEMORY_STATES_KNOWLEDGE_ITEMS_ItemId",
                        column: x => x.ItemId,
                        principalTable: "KNOWLEDGE_ITEMS",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "REVIEW_LOGS",
                columns: table => new
                {
                    Id = table.Column<string>(type: "TEXT", nullable: false),
                    SessionId = table.Column<string>(type: "TEXT", nullable: false),
                    ItemId = table.Column<string>(type: "TEXT", nullable: false),
                    QuizType = table.Column<string>(type: "TEXT", maxLength: 32, nullable: false),
                    PromptSnapshot = table.Column<string>(type: "TEXT", nullable: false),
                    UserAnswer = table.Column<string>(type: "TEXT", nullable: false),
                    HintUsedCount = table.Column<int>(type: "INTEGER", nullable: false),
                    EvaluationJson = table.Column<string>(type: "TEXT", nullable: false),
                    FollowupHistoryJson = table.Column<string>(type: "TEXT", nullable: false),
                    SuggestedRating = table.Column<int>(type: "INTEGER", nullable: false),
                    FinalRating = table.Column<int>(type: "INTEGER", nullable: false),
                    DurationMs = table.Column<int>(type: "INTEGER", nullable: false),
                    ReviewedAt = table.Column<string>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_REVIEW_LOGS", x => x.Id);
                    table.ForeignKey(
                        name: "FK_REVIEW_LOGS_KNOWLEDGE_ITEMS_ItemId",
                        column: x => x.ItemId,
                        principalTable: "KNOWLEDGE_ITEMS",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_REVIEW_LOGS_STUDY_SESSIONS_SessionId",
                        column: x => x.SessionId,
                        principalTable: "STUDY_SESSIONS",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_KnowledgeItems_DeckId_ModuleType",
                table: "KNOWLEDGE_ITEMS",
                columns: new[] { "DeckId", "ModuleType" });

            migrationBuilder.CreateIndex(
                name: "IX_MemoryStates_DueAt_State",
                table: "MEMORY_STATES",
                columns: new[] { "DueAt", "State" });

            migrationBuilder.CreateIndex(
                name: "IX_ReviewLogs_ItemId_ReviewedAt",
                table: "REVIEW_LOGS",
                columns: new[] { "ItemId", "ReviewedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_ReviewLogs_SessionId",
                table: "REVIEW_LOGS",
                column: "SessionId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "APP_SETTINGS");

            migrationBuilder.DropTable(
                name: "MEMORY_STATES");

            migrationBuilder.DropTable(
                name: "REVIEW_LOGS");

            migrationBuilder.DropTable(
                name: "KNOWLEDGE_ITEMS");

            migrationBuilder.DropTable(
                name: "STUDY_SESSIONS");

            migrationBuilder.DropTable(
                name: "DECKS");
        }
    }
}
