package com.tushar.demo.timetracker.integration;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tushar.demo.timetracker.config.JwtUtils;
import com.tushar.demo.timetracker.dto.request.OnboardingRequestDTO;
import com.tushar.demo.timetracker.model.Project;
import com.tushar.demo.timetracker.model.Tags;
import com.tushar.demo.timetracker.model.TimeEntry;
import com.tushar.demo.timetracker.model.Users;
import com.tushar.demo.timetracker.repository.TagsRepository;
import com.tushar.demo.timetracker.repository.TimeEntryRepository;
import com.tushar.demo.timetracker.repository.TimeEntryDetailRepository;
import com.tushar.demo.timetracker.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpTimeoutException;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

import jakarta.annotation.PreDestroy;

@Service
public class AgenticKnowledgeSyncService {
    private static final Logger logger = LoggerFactory.getLogger(AgenticKnowledgeSyncService.class);
    private static final int BACKFILL_PAGE_SIZE = 250;

    // Static shared HttpClient for efficient resource management
    private static final HttpClient SHARED_HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(30))
            .build();

    private static final long BACKFILL_HORIZON_BUFFER_HOURS = 1L;
    // Minimum interval between two triggered backfills to avoid hammering on every spin-down cycle.
    private static final long BACKFILL_RATE_LIMIT_HOURS = 6L;
    // For first-run (no cursor): look back this many days instead of fetching everything.
    private static final long BACKFILL_INITIAL_LOOKBACK_DAYS = 30L;

    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;
    private final boolean enabled;
    private final String baseUrl;
    private final Duration requestTimeout;

    /**
     * How long to wait for a sleeping instance to get up. Deliberately much
     * longer than {@link #requestTimeout}: this is one request, made once, and
     * giving up on it early is what put working time entries into FAILED.
     */
    private static final Duration WAKE_TIMEOUT = Duration.ofSeconds(90);

    /** How long the upstream is assumed to stay awake after answering. */
    private static final long ASSUME_AWAKE_MILLIS = 5L * 60L * 1000L;

    private final java.util.concurrent.atomic.AtomicLong lastContactEpochMillis =
            new java.util.concurrent.atomic.AtomicLong(0L);
    private final TimeEntryRepository timeEntryRepository;
    private final TimeEntryDetailRepository timeEntryDetailRepository;
    private final UserRepository userRepository;
    private final TagsRepository tagsRepository;
    private final JwtUtils jwtUtils;
    private final long bridgeTokenTtlSeconds;
    private final int maxAttempts;
    private final long retryBackoffMs;
    private final long upstreamCooldownMillis;

    private final AtomicLong upstreamCooldownUntilEpochMillis = new AtomicLong(0L);

    /**
     * Why the last sync on this thread did not go through.
     *
     * Every sync method answers only true or false, so the outbox used to
     * record "syncTask returned false" and nothing else: no status, no body,
     * no way to tell a broken event from a broken upstream. The outbox runs
     * on one scheduler thread and reads this straight after each dispatch.
     */
    public record SyncFailure(String reason, boolean outage, boolean outOfCredits) {}

    private static final ThreadLocal<SyncFailure> LAST_FAILURE = new ThreadLocal<>();

    /** How long to hold everything back once Agentic says its AI provider has run out of credits. */
    private final long quotaCooldownMillis;

    /**
     * Fire-and-forget worker for "catalog" syncs (projects, tags, onboarding) that
     * sit directly on a user-facing request path. These used to run inline, so a
     * cold or unreachable Agentic_Lyf could block "Create project" / "Finish
     * onboarding" for up to (request-timeout x max-attempts) seconds. They are
     * best-effort by nature — {@code postJson} already swallows failures — so we
     * hand them to a small bounded pool and return immediately. Durable syncs
     * (time entries) go through the DB-backed outbox and are unaffected.
     */
    private final ThreadPoolExecutor catalogSyncExecutor = new ThreadPoolExecutor(
            1, 2, 60L, TimeUnit.SECONDS,
            new LinkedBlockingQueue<>(500),
            runnable -> {
                Thread thread = new Thread(runnable, "agentic-catalog-sync");
                thread.setDaemon(true);
                return thread;
            }
    );

    @PreDestroy
    void shutdownCatalogSyncExecutor() {
        catalogSyncExecutor.shutdown();
        try {
            if (!catalogSyncExecutor.awaitTermination(5, TimeUnit.SECONDS)) {
                catalogSyncExecutor.shutdownNow();
            }
        } catch (InterruptedException e) {
            catalogSyncExecutor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }

    private void dispatchCatalogSync(String label, Runnable task) {
        try {
            catalogSyncExecutor.execute(() -> {
                try {
                    task.run();
                } catch (Exception e) {
                    logger.warn("Agentic {} async sync failed: {}", label, e.getMessage());
                }
            });
        } catch (RejectedExecutionException e) {
            // Queue full (Agentic down for a long stretch + heavy edit activity).
            // Drop it: the next successful sync re-sends the current state via the
            // deterministic sync_event_key, so nothing is permanently lost.
            logger.warn("Agentic {} sync dropped — catalog sync queue saturated", label);
        }
    }

    public static final class SyncBackfillResult {
        private final boolean configured;
        private final int requested;
        private final int scanned;
        private final int synced;
        private final int failed;
        private final int skippedActive;

        public SyncBackfillResult(
                boolean configured,
                int requested,
                int scanned,
                int synced,
                int failed,
                int skippedActive) {
            this.configured = configured;
            this.requested = requested;
            this.scanned = scanned;
            this.synced = synced;
            this.failed = failed;
            this.skippedActive = skippedActive;
        }

        public boolean isConfigured() {
            return configured;
        }

        public int getRequested() {
            return requested;
        }

        public int getScanned() {
            return scanned;
        }

        public int getSynced() {
            return synced;
        }

        public int getFailed() {
            return failed;
        }

        public int getSkippedActive() {
            return skippedActive;
        }
    }

    public AgenticKnowledgeSyncService(
            TimeEntryRepository timeEntryRepository,
            TimeEntryDetailRepository timeEntryDetailRepository,
            UserRepository userRepository,
            TagsRepository tagsRepository,
            JwtUtils jwtUtils,
            @Value("${agentic.sync.enabled:false}") boolean enabled,
            @Value("${agentic.sync.base-url:}") String baseUrl,
            @Value("${agentic.sync.bridge-token-ttl-seconds:180}") long bridgeTokenTtlSeconds,
            @Value("${agentic.sync.max-attempts:2}") int maxAttempts,
            @Value("${agentic.sync.retry-backoff-ms:750}") long retryBackoffMs,
            @Value("${agentic.sync.upstream-cooldown-seconds:120}") long upstreamCooldownSeconds,
            @Value("${agentic.sync.quota-cooldown-seconds:600}") long quotaCooldownSeconds,
            @Value("${agentic.sync.connect-timeout-ms:5000}") long connectTimeoutMs,
            @Value("${agentic.sync.request-timeout-ms:30000}") long requestTimeoutMs) {
        this.timeEntryRepository = timeEntryRepository;
        this.timeEntryDetailRepository = timeEntryDetailRepository;
        this.userRepository = userRepository;
        this.tagsRepository = tagsRepository;
        this.jwtUtils = jwtUtils;
        this.enabled = enabled;
        this.baseUrl = normalizeBaseUrl(baseUrl);
        this.bridgeTokenTtlSeconds = bridgeTokenTtlSeconds;
        this.maxAttempts = Math.max(1, maxAttempts);
        this.retryBackoffMs = Math.max(0L, retryBackoffMs);
        this.upstreamCooldownMillis = Math.max(0L, upstreamCooldownSeconds) * 1000L;
        this.quotaCooldownMillis = Math.max(0L, quotaCooldownSeconds) * 1000L;
        this.requestTimeout = Duration.ofMillis(requestTimeoutMs);
        this.objectMapper = new ObjectMapper();
        // Use shared HttpClient for resource efficiency, or create custom one if specific timeout needed
        this.httpClient = connectTimeoutMs > 0 && connectTimeoutMs != 30000
                ? HttpClient.newBuilder().connectTimeout(Duration.ofMillis(connectTimeoutMs)).build()
                : SHARED_HTTP_CLIENT;
    }

    public boolean isConfiguredForSync() {
        return isConfigured();
    }

    /** The reason the last sync on this thread failed, cleared as it is read. Null when none was recorded. */
    public SyncFailure takeLastFailure() {
        SyncFailure failure = LAST_FAILURE.get();
        LAST_FAILURE.remove();
        return failure;
    }

    private void recordFailure(String reason, boolean outage, boolean outOfCredits) {
        LAST_FAILURE.set(new SyncFailure(reason, outage, outOfCredits));
    }

    /**
     * Read a failed response and remember why it failed.
     *
     * An upstream that is down, overloaded or out of AI credits fails every
     * event the same way, through no fault of the event: that is an outage, and
     * the whole queue should wait it out rather than burn each event's attempts
     * in turn. Anything else is about this one request.
     */
    private void recordFailedResponse(String syncType, int status, String body) {
        String detail = extractDetail(body);
        String lower = body == null ? "" : body.toLowerCase(java.util.Locale.ROOT);
        boolean outOfCredits = lower.contains("insufficient_quota")
                || lower.contains("credit_balance_exhausted")
                || lower.contains("no credits remaining")
                || lower.contains("exceeded your current quota");
        if (outOfCredits) {
            activateCooldown(syncType, status, quotaCooldownMillis);
            recordFailure(
                    "Your alter ego's AI provider is out of credits, so it can't store new entries. "
                            + "They are waiting and will go through once it's topped up.",
                    true,
                    true
            );
            return;
        }
        boolean outage = status == 408 || status == 429 || status == 502 || status == 503 || status == 504 || status == 521;
        if (outage) {
            activateUpstreamCooldown(syncType, status);
        }
        recordFailure("Alter ego answered " + status + (detail.isBlank() ? "" : ": " + detail), outage, false);
    }

    /** The useful part of an error body: FastAPI's "detail" when there is one, cut to a readable length. */
    private String extractDetail(String body) {
        if (body == null || body.isBlank()) {
            return "";
        }
        String text = body.trim();
        try {
            Map<String, Object> parsed = objectMapper.readValue(text, new TypeReference<>() {});
            Object detail = parsed.get("detail");
            if (detail == null) {
                detail = parsed.get("message");
            }
            if (detail != null) {
                text = String.valueOf(detail);
            }
        } catch (Exception ignored) {
            // Not JSON; use the body as it is.
        }
        text = text.replaceAll("\\s+", " ");
        return text.length() > 160 ? text.substring(0, 157) + "..." : text;
    }

    /**
     * Wake the Agentic service before asking it to do anything.
     *
     * Agentic runs on an instance that sleeps when idle, and its cold start
     * takes forty to sixty seconds — longer than the per-request timeout. So a
     * time entry saved while it slept did not fail because anything was wrong
     * with it: the request simply timed out waiting for the server to get up,
     * twice, and the event landed in FAILED. Production logs showed exactly
     * that, over and over, each time for a different entry:
     *
     *   Agentic time_entry sync request failed: request timed out
     *   Agentic outbox retry scheduled eventId=12688 attempt=1 nextIn=30s
     *
     * Pressing Retry hit a cold instance again and failed the same way, which
     * is why the failed count never went down.
     *
     * One cheap GET, with a timeout long enough to cover the whole cold start,
     * gets the server up before the real work is sent. Once it has answered,
     * it stays awake for a while, so this only pays that cost once rather than
     * per event.
     *
     * @return true when the upstream answered and work should proceed.
     */
    public boolean ensureUpstreamAwake() {
        if (!isConfigured()) {
            return false;
        }

        long sinceLastContact = System.currentTimeMillis() - lastContactEpochMillis.get();
        if (sinceLastContact < ASSUME_AWAKE_MILLIS) {
            return true;
        }

        try {
            HttpRequest request = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + "/api/health"))
                    .timeout(WAKE_TIMEOUT)
                    .header("Accept", "application/json")
                    .GET()
                    .build();

            HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
            boolean awake = response.statusCode() >= 200 && response.statusCode() < 300;
            if (awake) {
                markUpstreamContact();
                logger.info("Agentic upstream is awake — took {}s", sinceLastContact / 1000);
            } else {
                logger.warn("Agentic upstream wake-up returned status {}", response.statusCode());
            }
            return awake;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } catch (Exception e) {
            logger.warn("Agentic upstream did not wake: {}", e.getMessage());
            return false;
        }
    }

    /** Remember that the upstream answered, so the next call can skip the wake-up. */
    void markUpstreamContact() {
        lastContactEpochMillis.set(System.currentTimeMillis());
    }

    public long getUpstreamCooldownRemainingSeconds() {
        long remainingMillis = upstreamCooldownUntilEpochMillis.get() - System.currentTimeMillis();
        if (remainingMillis <= 0) {
            return 0L;
        }
        return (long) Math.ceil(remainingMillis / 1000.0);
    }

    public void syncOnboarding(OnboardingRequestDTO request, Users user) {
        if (!isConfigured()) {
            return;
        }
        // Off the request thread: onboarding completion must not wait on Agentic_Lyf,
        // which is often mid-cold-start at exactly the moment a new user finishes.
        dispatchCatalogSync("onboarding", () -> syncOnboardingBlocking(request, user));
    }

    private void syncOnboardingBlocking(OnboardingRequestDTO request, Users user) {
        try {
            List<Map<String, Object>> goals = mapGoals(request.getGoals());
            List<String> preferences = mapPreferences(request.getAnswers());
            Map<String, Object> mentorMap = toMapOrEmpty(request.getMentor());
            Map<String, Object> coachPreferences = sanitizeMap(request.getCoachPreferences());
            Map<String, Object> domainPreferences = sanitizeMap(request.getDomainPreferences());

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("role", request.getRole());
            payload.put("goals", goals);
            payload.put("preferences", preferences);
            payload.put("mentor", mentorMap);
            payload.put("preferredTone", request.getPreferredTone());
            payload.put("coach_preferences", coachPreferences);
            payload.put("domain_preferences", domainPreferences);

            Map<String, Object> plannerMap = toMapOrEmpty(request.getPlanner());
            if (!plannerMap.containsKey("goals")) {
                plannerMap.put("goals", goals);
            }
            if (!plannerMap.containsKey("availability") && request.getSchedule() != null) {
                plannerMap.put("availability", toMapOrEmpty(request.getSchedule()));
            }
            payload.put("planner", plannerMap);
            payload.put(
                    "preference_profile",
                    buildPreferenceProfile(
                            request.getRole(),
                            request.getPreferredTone(),
                            preferences,
                            goals,
                            plannerMap,
                            mentorMap,
                            coachPreferences,
                            domainPreferences
                    )
            );

            postJson("/api/knowledge/onboarding", payload, "onboarding", user);
        } catch (Exception e) {
            logger.warn("Agentic onboarding sync skipped due to payload error: {}", e.getMessage());
        }
    }

    public boolean syncTimeEntry(TimeEntry entry, Users user, String sourceAction) {
        return syncTimeEntry(entry, user, sourceAction, null);
    }

    public boolean syncTimeEntry(TimeEntry entry, Users user, String sourceAction, Map<String, Object> detailSnapshot) {
        if (!isConfigured() || entry == null) {
            return false;
        }

        if (entry.getEndTime() == null) {
            logger.debug("Skipping Agentic time-entry sync for running entry {} (sourceAction={})", entry.getId(), sourceAction);
            return false;
        }

        try {
            String description = safeText(entry.getDescription(), "Untitled task");
            Long durationSeconds = entry.getDuration() != null ? entry.getDuration() : 0L;
            long durationMinutes = Math.max(0L, Math.round(durationSeconds / 60.0));

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_timetracker");
            context.put("source_action", sourceAction);
            context.put("category", "time_entry");
            context.put("time_entry_id", entry.getId());
            if (entry.getId() != null) {
                context.put("sync_event_key", "alterego:time_entry:" + entry.getId());
            }
            context.put("description", description);
            context.put("start_time", entry.getStartTime() != null ? entry.getStartTime().toString() : null);
            context.put("end_time", entry.getEndTime().toString());
            context.put("duration_seconds", durationSeconds);
            context.put("duration_minutes", durationMinutes);
            context.put("project_id", entry.getProject() != null ? entry.getProject().getId() : null);
            context.put("project_name", entry.getProject() != null ? entry.getProject().getName() : null);
            List<Long> tagIds = safeTagIds(entry, "sync_time_entry");
            context.put("tag_ids", tagIds);
            context.put("tags", resolveTagNames(tagIds));
            context.put("billable", entry.isBillable());
            context.put("position_top", entry.getPositionTop());
            context.put("position_left", entry.getPositionLeft());
            context.put("weekday", entry.getStartTime() != null ? entry.getStartTime().getDayOfWeek().toString() : null);
            context.put("hour_of_day", entry.getStartTime() != null ? entry.getStartTime().getHour() : null);
            context.put("user_id", user != null ? user.getId() : null);
            context.put("user_email", user != null ? user.getEmail() : null);

            // Bug 6: prefer the snapshot captured at enqueue time (if present) so retries reflect the moment the
            // event was queued; otherwise fall back to current persisted detail.
            if (detailSnapshot != null && !detailSnapshot.isEmpty()) {
                context.put("linked_goal", safeText(asString(detailSnapshot.get("linkedGoal")), null));
                context.put("focus_score", detailSnapshot.get("focusScore"));
                context.put("energy_score", detailSnapshot.get("energyScore"));
                context.put("blockers", safeText(asString(detailSnapshot.get("blockers")), null));
                context.put("context_notes", safeText(asString(detailSnapshot.get("contextNotes")), null));
                context.put("ai_detail", safeText(asString(detailSnapshot.get("aiDetail")), null));
            } else if (entry.getId() != null) {
                timeEntryDetailRepository.findByTimeEntryId(entry.getId()).ifPresent(detail -> {
                    context.put("linked_goal", safeText(detail.getLinkedGoal(), null));
                    context.put("focus_score", detail.getFocusScore());
                    context.put("energy_score", detail.getEnergyScore());
                    context.put("blockers", safeText(detail.getBlockers(), null));
                    context.put("context_notes", safeText(detail.getContextNotes(), null));
                    context.put("ai_detail", safeText(detail.getAiDetail(), null));
                });
            }

            String responseText = "Recorded " + durationMinutes + " minutes for \"" + description + "\""
                    + (entry.getProject() != null ? " under project \"" + safeText(entry.getProject().getName(), "") + "\"." : ".");

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agent_type", "time_entry");
            payload.put("user_input", "Log time entry: " + description);
            payload.put("agent_response", responseText);
            payload.put("context", context);

            return postJson("/api/knowledge/interactions", payload, "time_entry", user);
        } catch (Exception e) {
            logger.warn("Agentic time-entry sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    public SyncBackfillResult syncHistoricalTimeEntries(Users user, int maxEntries) {
        if (!isConfigured() || user == null || user.getId() == null) {
            int requestedWhenUnavailable = Math.max(0, maxEntries);
            return new SyncBackfillResult(false, requestedWhenUnavailable, 0, 0, 0, 0);
        }

        // Determine the horizon: if a cursor exists, only resync entries newer than
        // (lastBackfillAt - buffer) to catch any stragglers; otherwise fall back to
        // the last BACKFILL_INITIAL_LOOKBACK_DAYS days so the first run is bounded.
        Instant lastBackfillAt = user.getAgenticLastBackfillAt();
        LocalDateTime horizon;
        if (lastBackfillAt != null) {
            horizon = LocalDateTime.ofInstant(
                    lastBackfillAt.minusSeconds(BACKFILL_HORIZON_BUFFER_HOURS * 3600L),
                    ZoneOffset.UTC
            );
        } else {
            horizon = LocalDateTime.now(ZoneOffset.UTC).minusDays(BACKFILL_INITIAL_LOOKBACK_DAYS);
        }

        int requested = maxEntries > 0
                ? maxEntries
                : (int) Math.min(Integer.MAX_VALUE, timeEntryRepository.countByUserIdAndStartTimeAfter(user.getId(), horizon));

        int scanned = 0;
        int synced = 0;
        int failed = 0;
        int skippedActive = 0;
        int offset = 0;
        LocalDateTime mostRecentStartTime = null;

        while (scanned < requested) {
            int remaining = requested - scanned;
            int batchLimit = Math.min(BACKFILL_PAGE_SIZE, remaining);

            List<TimeEntry> batch = lastBackfillAt != null
                    ? timeEntryRepository.findByUserIdAndStartTimeAfterPaged(user.getId(), horizon, batchLimit, offset)
                    : timeEntryRepository.findByUserIdOrderByStartTimeDescPaged(user.getId(), batchLimit, offset);
            if (batch.isEmpty()) {
                break;
            }

            for (TimeEntry entry : batch) {
                scanned += 1;
                if (entry.getEndTime() == null) {
                    skippedActive += 1;
                    continue;
                }

                boolean success = syncTimeEntry(entry, user, "backfill_time_entry");
                if (success) {
                    synced += 1;
                    if (entry.getStartTime() != null &&
                            (mostRecentStartTime == null || entry.getStartTime().isAfter(mostRecentStartTime))) {
                        mostRecentStartTime = entry.getStartTime();
                    }
                } else {
                    failed += 1;
                }
            }

            offset += batch.size();
            if (batch.size() < batchLimit) {
                break;
            }
        }

        // Advance the cursor to the most recent entry successfully synced this run.
        if (mostRecentStartTime != null) {
            try {
                Instant newCursor = mostRecentStartTime.toInstant(ZoneOffset.UTC);
                user.setAgenticLastBackfillAt(newCursor);
                userRepository.save(user);
                logger.info(
                        "Agentic backfill cursor advanced for user={} newCursor={}",
                        user.getEmail(), newCursor
                );
            } catch (Exception cursorError) {
                logger.warn(
                        "Failed to persist backfill cursor for user={}: {}",
                        user.getEmail(), cursorError.getMessage()
                );
            }
        }

        logger.info(
                "Agentic backfill completed for user={} horizon={} requested={} scanned={} synced={} failed={} skipped_active={}",
                user.getEmail(),
                horizon,
                requested,
                scanned,
                synced,
                failed,
                skippedActive
        );

        return new SyncBackfillResult(true, requested, scanned, synced, failed, skippedActive);
    }

    public SyncBackfillResult syncHistoricalTimeEntries(Users user) {
        return syncHistoricalTimeEntries(user, 0);
    }

    /**
     * Returns true if enough time has passed since the last backfill to allow a new one.
     * Prevents redundant full re-backfills on every Agentic_lyf spin-down/up cycle.
     */
    public boolean isBackfillAllowed(Users user) {
        if (user == null) {
            return false;
        }
        Instant lastBackfillAt = user.getAgenticLastBackfillAt();
        if (lastBackfillAt == null) {
            return true; // First run — always allow
        }
        long hoursSinceLast = Duration.between(lastBackfillAt, Instant.now()).toHours();
        return hoursSinceLast >= BACKFILL_RATE_LIMIT_HOURS;
    }

    public boolean syncHabitSnapshot(Map<String, Object> habitSnapshot, Users user, String sourceAction) {
        if (!isConfigured() || habitSnapshot == null || habitSnapshot.isEmpty()) {
            return false;
        }

        try {
            Map<String, Object> summary = asMap(habitSnapshot.get("summary"));
            Map<String, Object> dailyCompletionCounts = asMap(habitSnapshot.get("dailyCompletionCounts"));
            List<Object> habits = asList(habitSnapshot.get("habits"));
            String capturedAt = asString(habitSnapshot.get("capturedAt"));
            String capturedDay = capturedAt.length() >= 10 ? capturedAt.substring(0, 10) : "latest";

            List<String> habitHighlights = buildHabitHighlights(habits, 4);
            int recentCompletionTotal = sumRecentDailyCompletions(dailyCompletionCounts, 7);

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_task_manager");
            context.put("source_action", sourceAction);
            context.put("category", "habit_snapshot");
            context.put("captured_at", capturedAt);
            context.put("sync_event_key", "alterego:habit_snapshot:" + capturedDay);
            context.put("summary", summary);
            context.put("daily_completion_counts", dailyCompletionCounts);
            context.put("habits", habits);
            context.put("user_id", user != null ? user.getId() : null);
            context.put("user_email", user != null ? user.getEmail() : null);
            context.put("total_habits", toInt(summary.get("totalHabits")));
            context.put("total_completion_events", toInt(summary.get("totalCompletionEvents")));
            context.put("active_days", toInt(summary.get("activeDays")));
            context.put("current_run", toInt(summary.get("currentRun")));
            context.put("longest_run", toInt(summary.get("longestRun")));
            context.put("habit_highlights", habitHighlights);

            Map<String, Object> digest = new LinkedHashMap<>();
            digest.put("recent_days", Math.min(7, dailyCompletionCounts.size()));
            digest.put("recent_total_events", recentCompletionTotal);
            context.put("daily_completion_digest", digest);

            // Build rich habit descriptions using enriched data from frontend
            List<String> richHabitDescriptions = buildRichHabitDescriptions(habits, 5);
            String habitsDetailText = richHabitDescriptions.isEmpty()
                ? "No habits tracked yet."
                : String.join("\n• ", richHabitDescriptions);

            String highlightsText = habitHighlights.isEmpty()
                ? "No standout habits in this snapshot"
                : String.join("; ", habitHighlights);

            String responseText = String.format(
                "Habit Snapshot (%s): Tracking %d habits with %d total completions across %d active days. " +
                "Current momentum: %d-day streak (best: %d days).\n\n" +
                "Habit Details:\n• %s\n\n" +
                "Quick Stats: %s",
                capturedDay,
                toInt(summary.get("totalHabits")),
                toInt(summary.get("totalCompletionEvents")),
                toInt(summary.get("activeDays")),
                toInt(summary.get("currentRun")),
                toInt(summary.get("longestRun")),
                habitsDetailText,
                highlightsText
            );

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agent_type", "habit_progress");
            payload.put("user_input", "Habit progress snapshot update");
            payload.put("agent_response", responseText);
            payload.put("context", context);

            return postJson("/api/knowledge/interactions", payload, "habit_progress", user);
        } catch (Exception e) {
            logger.warn("Agentic habit snapshot sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    public boolean syncTaskBoard(Users user, String tasksJson) {
        return syncTaskBoard(user, tasksJson, null, "task_board_snapshot");
    }

    public boolean syncTaskBoard(Users user, String tasksJson, String capturedAt, String sourceAction) {
        if (!isConfigured() || user == null || user.getId() == null) {
            return false;
        }

        try {
            List<Object> tasks;
            try {
                if (tasksJson == null || tasksJson.isBlank()) {
                    tasks = List.of();
                } else {
                    tasks = objectMapper.readValue(tasksJson, new TypeReference<>() {});
                }
            } catch (Exception parseError) {
                logger.warn(
                        "Task board JSON parse failed for user {}; sending empty tasks. Error: {}",
                        user.getEmail(),
                        parseError.getMessage()
                );
                tasks = List.of();
            }

            int taskCount = tasks.size();
            int activeCount = 0;
            int completedCount = 0;
            int overdueCount = 0;
            int dueTodayCount = 0;
            String today = java.time.LocalDate.now().toString();

            for (Object rawTask : tasks) {
                Map<String, Object> task = asMap(rawTask);
                if (task.isEmpty()) {
                    continue;
                }

                String status = asString(task.get("status")).toLowerCase().trim();
                boolean completed = "done".equals(status)
                        || "completed".equals(status)
                        || Boolean.TRUE.equals(task.get("completed"))
                        || Boolean.TRUE.equals(task.get("done"));
                if (completed) {
                    completedCount++;
                } else {
                    activeCount++;
                }

                String dueDate = asString(task.get("dueDate"));
                if (dueDate.isBlank()) {
                    dueDate = asString(task.get("due_date"));
                }
                if (!dueDate.isBlank() && dueDate.length() >= 10) {
                    String dueDay = dueDate.substring(0, 10);
                    if (!completed) {
                        if (dueDay.compareTo(today) < 0) {
                            overdueCount++;
                        } else if (dueDay.equals(today)) {
                            dueTodayCount++;
                        }
                    }
                }
            }

            String resolvedCapturedAt = (capturedAt == null || capturedAt.isBlank())
                    ? java.time.LocalDateTime.now().toString()
                    : capturedAt;

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_task_board");
            context.put("source_action", safeText(sourceAction, "task_board_snapshot"));
            context.put("category", "task_board_snapshot");
            context.put("captured_at", resolvedCapturedAt);
            context.put("updated_at", resolvedCapturedAt);
            context.put("sync_event_key", "alterego:task_board:" + user.getId());
            context.put("tasks", tasks);
            context.put("taskCount", taskCount);
            context.put("activeCount", activeCount);
            context.put("completedCount", completedCount);
            context.put("overdueCount", overdueCount);
            context.put("dueTodayCount", dueTodayCount);
            context.put("user_id", user.getId());
            context.put("user_email", user.getEmail());

            String responseText = String.format(
                    "Task board snapshot: %d tasks (%d active, %d completed, %d overdue, %d due today).",
                    taskCount, activeCount, completedCount, overdueCount, dueTodayCount
            );

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agent_type", "task_board_snapshot");
            payload.put("user_input", "Task board snapshot update");
            payload.put("agent_response", responseText);
            payload.put("context", context);

            return postJson("/api/knowledge/interactions", payload, "task_board_snapshot", user);
        } catch (Exception e) {
            logger.warn("Agentic task board sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    /**
     * Sync a single task as its own atomic vector to Agentic_Lyf (category {@code task_entry}).
     *
     * <p>This complements {@link #syncTaskBoard} (which sends the whole board as one snapshot)
     * by emitting one entry per task so the intelligence layer can build per-task embeddings —
     * enabling semantic retrieval like "what tasks am I avoiding?" or "tasks linked to my career goal".
     *
     * <p>Uses a deterministic {@code sync_event_key} ("alterego:task_entry:&lt;userId&gt;:&lt;taskId&gt;")
     * so re-syncs upsert in place rather than duplicating.
     *
     * @return true if the post succeeded, false otherwise
     */
    public boolean syncTask(Users user, Map<String, Object> task, String capturedAt, String sourceAction) {
        if (!isConfigured() || user == null || user.getId() == null || task == null || task.isEmpty()) {
            return false;
        }

        try {
            String taskId = asString(task.get("id"));
            if (taskId.isBlank()) {
                taskId = asString(task.get("taskId"));
            }
            if (taskId.isBlank()) {
                // Without an ID we can't make a deterministic key.
                recordFailure("This task has no id, so it can't be stored", false, false);
                return false;
            }
            String title = safeText(asString(task.get("title")), "Untitled task");
            String status = asString(task.get("status"));
            String priority = asString(task.get("priority"));
            String dueDate = asString(task.get("dueDate"));
            if (dueDate.isBlank()) {
                dueDate = asString(task.get("due_date"));
            }
            String linkedGoal = asString(task.get("linkedGoal"));
            if (linkedGoal.isBlank()) {
                linkedGoal = asString(task.get("linked_goal"));
            }
            Object estimatedDuration = task.get("estimatedDuration");
            if (estimatedDuration == null) {
                estimatedDuration = task.get("estimated_duration");
            }
            String noteToAI = asString(task.get("noteToAI"));
            if (noteToAI.isBlank()) {
                noteToAI = asString(task.get("note_to_ai"));
            }

            String resolvedCapturedAt = (capturedAt == null || capturedAt.isBlank())
                    ? java.time.LocalDateTime.now().toString()
                    : capturedAt;

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_task_board");
            context.put("source_action", safeText(sourceAction, "task_entry_sync"));
            context.put("category", "task_entry");
            context.put("task_id", taskId);
            context.put("title", title);
            context.put("status", status);
            context.put("priority", priority);
            context.put("due_date", dueDate);
            context.put("linked_goal", linkedGoal);
            context.put("estimated_duration", estimatedDuration);
            if (!noteToAI.isBlank()) {
                context.put("note_to_ai", noteToAI);
            }
            context.put("captured_at", resolvedCapturedAt);
            context.put("sync_event_key", "alterego:task_entry:" + user.getId() + ":" + taskId);
            context.put("user_id", user.getId());
            context.put("user_email", user.getEmail());

            String responseText = String.format(
                    "Task sync: %s [%s, priority=%s%s]",
                    title,
                    status.isBlank() ? "no-status" : status,
                    priority.isBlank() ? "—" : priority,
                    dueDate.isBlank() ? "" : ", due=" + dueDate
            );

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agent_type", "task_entry");
            payload.put("user_input", "Task sync");
            payload.put("agent_response", responseText);
            payload.put("context", context);

            return postJson("/api/knowledge/interactions", payload, "task_entry", user);
        } catch (Exception e) {
            logger.warn("Agentic per-task sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    public boolean syncGoalProgress(Map<String, Object> goalSnapshot, Users user, String sourceAction) {
        if (!isConfigured() || goalSnapshot == null || goalSnapshot.isEmpty() || user == null || user.getId() == null) {
            return false;
        }

        try {
            String goalId = asString(goalSnapshot.get("goalId"));
            if (goalId.isBlank()) {
                goalId = asString(goalSnapshot.get("id"));
            }
            String title = safeText(asString(goalSnapshot.get("title")), "Untitled Goal");
            String category = safeText(asString(goalSnapshot.get("category")), "");
            String priority = safeText(asString(goalSnapshot.get("priority")), "");
            String endDate = safeText(asString(goalSnapshot.get("endDate")), "");
            Integer progressPercent = goalSnapshot.get("progressPercent") instanceof Number n
                    ? n.intValue() : null;
            String status = safeText(asString(goalSnapshot.get("status")), "ACTIVE");
            Object milestonesCompleted = goalSnapshot.get("milestonesCompleted");

            Long daysUntilDeadline = null;
            if (!endDate.isBlank()) {
                try {
                    java.time.LocalDate end = endDate.length() >= 10
                            ? java.time.LocalDate.parse(endDate.substring(0, 10))
                            : java.time.LocalDate.parse(endDate);
                    daysUntilDeadline = java.time.temporal.ChronoUnit.DAYS.between(java.time.LocalDate.now(), end);
                } catch (Exception parseErr) {
                    logger.debug("Goal endDate parse skipped for value {}: {}", endDate, parseErr.getMessage());
                }
            }

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_goals");
            context.put("source_action", safeText(sourceAction, "goal_update"));
            context.put("category", "goal_update");
            String syncKey = goalId.isBlank() ? String.valueOf(user.getId()) : goalId;
            context.put("sync_event_key", "alterego:goal:" + syncKey);
            context.put("goal_id", goalId);
            context.put("title", title);
            context.put("goal_category", category);
            context.put("priority", priority);
            context.put("end_date", endDate);
            context.put("progress_percent", progressPercent);
            context.put("status", status);
            context.put("days_until_deadline", daysUntilDeadline);
            if (milestonesCompleted != null) {
                context.put("milestones_completed", milestonesCompleted);
            }
            context.put("user_id", user.getId());
            context.put("user_email", user.getEmail());

            String responseText = String.format(
                    "Goal \"%s\" updated: %s%s%s",
                    title,
                    status,
                    progressPercent != null ? " at " + progressPercent + "%" : "",
                    daysUntilDeadline != null ? " (" + daysUntilDeadline + " days until deadline)" : ""
            );

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agent_type", "goal_update");
            payload.put("user_input", "Goal progress update: " + title);
            payload.put("agent_response", responseText);
            payload.put("context", context);

            return postJson("/api/knowledge/interactions", payload, "goal_update", user);
        } catch (Exception e) {
            logger.warn("Agentic goal progress sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    public boolean syncProject(Project project, Users user, String sourceAction) {
        if (!isConfigured() || project == null || project.getId() == null) {
            return false;
        }

        Map<String, Object> context = new LinkedHashMap<>();
        context.put("source", "alterego_projects");
        context.put("source_action", sourceAction);
        context.put("category", "project_catalog");
        context.put("sync_event_key", "alterego:project:" + project.getId());
        context.put("project_id", project.getId());
        context.put("project_name", safeText(project.getName(), "Untitled Project"));
        context.put("project_color", safeText(project.getColor(), ""));
        context.put("project_client", safeText(project.getClient(), ""));
        context.put("project_default", project.isDefault());
        context.put("deleted", false);
        context.put("user_id", user != null ? user.getId() : null);
        context.put("user_email", user != null ? user.getEmail() : null);

        String projectName = safeText(project.getName(), "Untitled Project");
        String responseText = "Project \"" + projectName + "\" synced.";
        dispatchCatalogSync("project_catalog", () ->
                syncInteractionEvent("project_catalog", "Project update: " + projectName, responseText, context, user));
        return true;
    }

    public boolean syncProjectDeletion(Long projectId, String projectName, Users user, String sourceAction) {
        if (!isConfigured() || projectId == null) {
            return false;
        }

        String safeProjectName = safeText(projectName, "Deleted project");
        Map<String, Object> context = new LinkedHashMap<>();
        context.put("source", "alterego_projects");
        context.put("source_action", sourceAction);
        context.put("category", "project_catalog");
        context.put("sync_event_key", "alterego:project:" + projectId);
        context.put("project_id", projectId);
        context.put("project_name", safeProjectName);
        context.put("deleted", true);
        context.put("user_id", user != null ? user.getId() : null);
        context.put("user_email", user != null ? user.getEmail() : null);

        String responseText = "Project \"" + safeProjectName + "\" was deleted.";
        dispatchCatalogSync("project_catalog", () ->
                syncInteractionEvent("project_catalog", "Delete project: " + safeProjectName, responseText, context, user));
        return true;
    }

    public boolean syncTag(Tags tag, Users user, String sourceAction) {
        if (!isConfigured() || tag == null || tag.getId() == null) {
            return false;
        }

        String tagName = safeText(tag.getName(), "Untitled Tag");
        Map<String, Object> context = new LinkedHashMap<>();
        context.put("source", "alterego_tags");
        context.put("source_action", sourceAction);
        context.put("category", "tag_catalog");
        context.put("sync_event_key", "alterego:tag:" + tag.getId());
        context.put("tag_id", tag.getId());
        context.put("tag_name", tagName);
        context.put("tag_color", safeText(tag.getColor(), ""));
        context.put("deleted", false);
        context.put("user_id", user != null ? user.getId() : null);
        context.put("user_email", user != null ? user.getEmail() : null);

        String responseText = "Tag \"" + tagName + "\" synced.";
        dispatchCatalogSync("tag_catalog", () ->
                syncInteractionEvent("tag_catalog", "Tag update: " + tagName, responseText, context, user));
        return true;
    }

    public boolean syncTagDeletion(Long tagId, String tagName, Users user, String sourceAction) {
        if (!isConfigured() || tagId == null) {
            return false;
        }

        String safeTagName = safeText(tagName, "Deleted tag");
        Map<String, Object> context = new LinkedHashMap<>();
        context.put("source", "alterego_tags");
        context.put("source_action", sourceAction);
        context.put("category", "tag_catalog");
        context.put("sync_event_key", "alterego:tag:" + tagId);
        context.put("tag_id", tagId);
        context.put("tag_name", safeTagName);
        context.put("deleted", true);
        context.put("user_id", user != null ? user.getId() : null);
        context.put("user_email", user != null ? user.getEmail() : null);

        String responseText = "Tag \"" + safeTagName + "\" was deleted.";
        dispatchCatalogSync("tag_catalog", () ->
                syncInteractionEvent("tag_catalog", "Delete tag: " + safeTagName, responseText, context, user));
        return true;
    }

    public boolean syncTimeEntryDeletion(TimeEntry entry, Users user, String sourceAction) {
        if (!isConfigured() || entry == null || entry.getId() == null) {
            return false;
        }

        try {
            String description = safeText(entry.getDescription(), "Untitled task");
            Long durationSeconds = entry.getDuration() != null ? entry.getDuration() : 0L;
            long durationMinutes = Math.max(0L, Math.round(durationSeconds / 60.0));

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_timetracker");
            context.put("source_action", sourceAction);
            context.put("category", "time_entry");
            context.put("time_entry_id", entry.getId());
            context.put("sync_event_key", "alterego:time_entry:" + entry.getId());
            context.put("description", description);
            context.put("start_time", entry.getStartTime() != null ? entry.getStartTime().toString() : null);
            context.put("end_time", entry.getEndTime() != null ? entry.getEndTime().toString() : null);
            context.put("duration_seconds", durationSeconds);
            context.put("duration_minutes", durationMinutes);
            context.put("project_id", entry.getProject() != null ? entry.getProject().getId() : null);
            context.put("project_name", entry.getProject() != null ? entry.getProject().getName() : null);
            List<Long> deletionTagIds = safeTagIds(entry, "sync_time_entry_deletion");
            context.put("tag_ids", deletionTagIds);
            context.put("tags", resolveTagNames(deletionTagIds));
            context.put("billable", entry.isBillable());
            context.put("deleted", true);
            context.put("user_id", user != null ? user.getId() : null);
            context.put("user_email", user != null ? user.getEmail() : null);

            String responseText = "Time entry \"" + description + "\" was deleted.";

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agent_type", "time_entry");
            payload.put("user_input", "Delete time entry: " + description);
            payload.put("agent_response", responseText);
            payload.put("context", context);

            // Use deletion-aware postJson that treats 404 as success:
            // if Agentic_lyf never had this entry (sync failed before deletion), the record
            // doesn't exist remotely — deleting a non-existent record is a no-op, not a failure.
            return postJsonDeletion("/api/knowledge/interactions", payload, "time_entry_deletion", user);
        } catch (Exception e) {
            logger.warn("Agentic time-entry deletion sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    public boolean syncTimeEntryContinuation(TimeEntry sourceEntry, TimeEntry continuedEntry, Users user, String sourceAction) {
        if (!isConfigured() || sourceEntry == null || continuedEntry == null || continuedEntry.getId() == null) {
            return false;
        }

        try {
            String description = safeText(continuedEntry.getDescription(), "Untitled task");

            Map<String, Object> context = new LinkedHashMap<>();
            context.put("source", "alterego_timetracker");
            context.put("source_action", sourceAction);
            context.put("category", "time_entry");
            context.put("time_entry_id", continuedEntry.getId());
            context.put("sync_event_key", "alterego:time_entry:" + continuedEntry.getId());
            context.put("continued_from_time_entry_id", sourceEntry.getId());
            context.put("description", description);
            context.put("start_time", continuedEntry.getStartTime() != null ? continuedEntry.getStartTime().toString() : null);
            context.put("end_time", null);
            context.put("duration_seconds", 0L);
            context.put("duration_minutes", 0L);
            context.put("project_id", continuedEntry.getProject() != null ? continuedEntry.getProject().getId() : null);
            context.put("project_name", continuedEntry.getProject() != null ? continuedEntry.getProject().getName() : null);
            List<Long> continuationTagIds = safeTagIds(continuedEntry, "sync_time_entry_continuation");
            context.put("tag_ids", continuationTagIds);
            context.put("tags", resolveTagNames(continuationTagIds));
            context.put("billable", continuedEntry.isBillable());
            context.put("active", true);
            context.put("continued", true);
            context.put("user_id", user != null ? user.getId() : null);
            context.put("user_email", user != null ? user.getEmail() : null);

            String responseText = "Continued timer for \"" + description + "\" as an active session.";
            return syncInteractionEvent("time_entry", "Continue time entry: " + description, responseText, context, user);
        } catch (Exception e) {
            logger.warn("Agentic time-entry continuation sync skipped due to payload error: {}", e.getMessage());
            return false;
        }
    }

    private int resolveRequestedEntries(Users user, int maxEntries) {
        if (maxEntries > 0) {
            return maxEntries;
        }

        long totalEntries = timeEntryRepository.countByUserId(user.getId());
        if (totalEntries <= 0) {
            return 0;
        }

        if (totalEntries > Integer.MAX_VALUE) {
            return Integer.MAX_VALUE;
        }

        return (int) totalEntries;
    }

    public Map<String, Object> runDailyCheckup(Users user, String checkupType, String date, String note) {
        return runDailyCheckup(user, checkupType, date, note, Map.of(), Map.of());
    }

    public Map<String, Object> runDailyCheckup(
            Users user,
            String checkupType,
            String date,
            String note,
            Map<String, Object> perspective,
            Map<String, Object> contextSnapshot) {
        if (!isConfigured()) {
            throw new IllegalStateException("Agentic sync is not configured");
        }
        if (user == null || user.getId() == null) {
            throw new IllegalArgumentException("Authenticated user context is required");
        }

        String normalizedType = safeText(checkupType, "").trim().toLowerCase();
        if (!"morning".equals(normalizedType) && !"evening".equals(normalizedType)) {
            throw new IllegalArgumentException("checkupType must be either 'morning' or 'evening'");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        if (date != null && !date.isBlank()) {
            payload.put("date", date.trim());
        }
        if (note != null && !note.isBlank()) {
            payload.put("note", note.trim());
        }
        if (perspective != null && !perspective.isEmpty()) {
            payload.put("perspective", perspective);
        }
        if (contextSnapshot != null && !contextSnapshot.isEmpty()) {
            payload.put("context_snapshot", contextSnapshot);
        }

        return postJsonForResponse(
                "/api/knowledge/checkups/" + normalizedType,
                payload,
                "daily_checkup_" + normalizedType,
                user
        );
    }

    private boolean postJson(String path, Map<String, Object> payload, String syncType, Users user) {
        try {
            String body = objectMapper.writeValueAsString(payload);
            HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + path))
                    .timeout(requestTimeout)
                    .header("Content-Type", "application/json")
                .header("Accept", "application/json");

            if (user != null) {
            String bridgeToken = jwtUtils.generateAgenticBridgeToken(user, bridgeTokenTtlSeconds);
            requestBuilder.header("X-Agentic-Bridge-Token", bridgeToken);
            requestBuilder.header("X-Agentic-User-Id", user.getId() != null ? user.getId().toString() : user.getEmail());
            }

            HttpRequest request = requestBuilder
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

            HttpResponse<String> response = sendWithRetry(request, syncType);
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                logger.info("Agentic {} sync successful for user {}", syncType, user != null ? user.getEmail() : "unknown");
                LAST_FAILURE.remove();
                return true;
            }

            logger.warn("Agentic {} sync failed with status {} and body {}", syncType, response.statusCode(), response.body());
            recordFailedResponse(syncType, response.statusCode(), response.body());
            return false;
        } catch (Exception e) {
            logger.warn("Agentic {} sync request failed: {}", syncType, e.getMessage());
            // Could not reach it at all, or it is already in cooldown: nothing to do with this request.
            recordFailure("Could not reach your alter ego: " + safeText(e.getMessage(), "no answer"), true, false);
            return false;
        }
    }

    /**
     * Like {@link #postJson} but treats HTTP 404 as success for deletion operations.
     * A 404 means the remote knowledge base never recorded the entry (e.g. the original SYNC
     * failed before the entry was deleted), so the deletion is already a no-op there.
     */
    private boolean postJsonDeletion(String path, Map<String, Object> payload, String syncType, Users user) {
        try {
            String body = objectMapper.writeValueAsString(payload);
            HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + path))
                    .timeout(requestTimeout)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json");

            if (user != null) {
                String bridgeToken = jwtUtils.generateAgenticBridgeToken(user, bridgeTokenTtlSeconds);
                requestBuilder.header("X-Agentic-Bridge-Token", bridgeToken);
                requestBuilder.header("X-Agentic-User-Id", user.getId() != null ? user.getId().toString() : user.getEmail());
            }

            HttpRequest request = requestBuilder
                    .POST(HttpRequest.BodyPublishers.ofString(body))
                    .build();

            HttpResponse<String> response = sendWithRetry(request, syncType);
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                logger.info("Agentic {} sync successful for user {}", syncType, user != null ? user.getEmail() : "unknown");
                LAST_FAILURE.remove();
                return true;
            }
            if (response.statusCode() == 404) {
                // Entry never existed on the remote — deletion is already satisfied.
                logger.info("Agentic {} treating 404 as success (entry not on remote) for user {}", syncType, user != null ? user.getEmail() : "unknown");
                return true;
            }

            logger.warn("Agentic {} sync failed with status {} and body {}", syncType, response.statusCode(), response.body());
            recordFailedResponse(syncType, response.statusCode(), response.body());
            return false;
        } catch (Exception e) {
            logger.warn("Agentic {} sync request failed: {}", syncType, e.getMessage());
            // Could not reach it at all, or it is already in cooldown: nothing to do with this request.
            recordFailure("Could not reach your alter ego: " + safeText(e.getMessage(), "no answer"), true, false);
            return false;
        }
    }

    private Map<String, Object> postJsonForResponse(String path, Map<String, Object> payload, String syncType, Users user) {
        try {
            String body = objectMapper.writeValueAsString(payload != null ? payload : Collections.emptyMap());
            HttpRequest.Builder requestBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(baseUrl + path))
                    .timeout(requestTimeout)
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json");

            if (user != null) {
                String bridgeToken = jwtUtils.generateAgenticBridgeToken(user, bridgeTokenTtlSeconds);
                requestBuilder.header("X-Agentic-Bridge-Token", bridgeToken);
                requestBuilder.header("X-Agentic-User-Id", user.getId() != null ? user.getId().toString() : user.getEmail());
            }

            HttpRequest request = requestBuilder
                    .POST(HttpRequest.BodyPublishers.ofString(body))
                    .build();

            HttpResponse<String> response = sendWithRetry(request, syncType);
            if (response.statusCode() >= 200 && response.statusCode() < 300) {
                logger.info("Agentic {} request successful for user {}", syncType, user != null ? user.getEmail() : "unknown");
                try {
                    return objectMapper.readValue(response.body(), new TypeReference<>() {});
                } catch (Exception parseError) {
                    logger.warn(
                            "Agentic {} response parse failed, returning raw payload: {}",
                            syncType,
                            parseError.getMessage()
                    );
                    Map<String, Object> fallback = new LinkedHashMap<>();
                    fallback.put("raw", response.body());
                    return fallback;
                }
            }

            String errorMessage = String.format(
                    "Agentic %s request failed with status %d",
                    syncType,
                    response.statusCode()
            );
            logger.warn("{} and body {}", errorMessage, response.body());
            throw new IllegalStateException(errorMessage + ": " + response.body());
        } catch (IllegalStateException e) {
            throw e;
        } catch (Exception e) {
            logger.warn("Agentic {} request failed: {}", syncType, e.getMessage());
            throw new IllegalStateException("Agentic " + syncType + " request failed", e);
        }
    }

    private HttpResponse<String> sendWithRetry(HttpRequest request, String syncType) throws Exception {
        long cooldownRemaining = getUpstreamCooldownRemainingSeconds();
        if (cooldownRemaining > 0) {
            throw new IllegalStateException(
                    "Agentic upstream cooldown active for " + cooldownRemaining + "s"
            );
        }

        HttpResponse<String> lastResponse = null;
        Exception lastException = null;

        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
                // It answered, whatever it said — so it is awake, and the next
                // batch can skip the wake-up.
                markUpstreamContact();

                if (response.statusCode() == 521) {
                    activateUpstreamCooldown(syncType, response.statusCode());
                    return response;
                }

                if (!isRetryableStatus(response.statusCode()) || attempt == maxAttempts) {
                    return response;
                }

                lastResponse = response;
                logger.warn(
                        "Agentic {} attempt {}/{} returned retryable status {}",
                        syncType,
                        attempt,
                        maxAttempts,
                        response.statusCode()
                );
            } catch (Exception e) {
                if (e instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                    throw e;
                }

                if (!isRetryableException(e) || attempt == maxAttempts) {
                    throw e;
                }

                lastException = e;
                logger.warn(
                        "Agentic {} attempt {}/{} failed with retryable transport error: {}",
                        syncType,
                        attempt,
                        maxAttempts,
                        e.getMessage()
                );
            }

            if (attempt < maxAttempts) {
                sleepBackoff(attempt);
            }
        }

        if (lastResponse != null) {
            return lastResponse;
        }
        if (lastException != null) {
            throw lastException;
        }

        throw new IllegalStateException("Agentic sync failed without response details");
    }

    private boolean isRetryableStatus(int statusCode) {
        return statusCode == 408 || statusCode == 429 || (statusCode >= 500 && statusCode != 521);
    }

    private void activateUpstreamCooldown(String syncType, int statusCode) {
        activateCooldown(syncType, statusCode, upstreamCooldownMillis);
    }

    private void activateCooldown(String syncType, int statusCode, long cooldownMillis) {
        if (cooldownMillis <= 0) {
            return;
        }

        long nextCooldownUntil = System.currentTimeMillis() + cooldownMillis;
        // Atomic update to prevent race conditions
        upstreamCooldownUntilEpochMillis.updateAndGet(current -> Math.max(current, nextCooldownUntil));

        logger.warn(
                "Agentic {} received upstream status {}. Activating cooldown for {}s.",
                syncType,
                statusCode,
                getUpstreamCooldownRemainingSeconds()
        );
    }

    private boolean isRetryableException(Exception exception) {
        Throwable root = rootCause(exception);
        return root instanceof HttpTimeoutException
                || root instanceof ConnectException
                || root instanceof SocketException
                || root instanceof IOException;
    }

    private Throwable rootCause(Throwable throwable) {
        Throwable current = throwable;
        while (current.getCause() != null && current.getCause() != current) {
            current = current.getCause();
        }
        return current;
    }

    private void sleepBackoff(int attempt) throws InterruptedException {
        if (retryBackoffMs <= 0) {
            return;
        }
        long delayMs = retryBackoffMs * attempt;
        Thread.sleep(delayMs);
    }

    private boolean isConfigured() {
        if (!enabled) {
            return false;
        }
        if (baseUrl.isBlank()) {
            logger.debug("Agentic sync enabled but AGENTIC_SYNC_BASE_URL is empty; skipping sync.");
            return false;
        }
        return true;
    }

    private String normalizeBaseUrl(String rawBaseUrl) {
        if (rawBaseUrl == null) {
            return "";
        }
        return rawBaseUrl.trim().replaceAll("/+$", "");
    }

    private Map<String, Object> asMap(Object value) {
        if (!(value instanceof Map<?, ?> rawMap)) {
            return new LinkedHashMap<>();
        }

        Map<String, Object> normalized = new LinkedHashMap<>();
        rawMap.forEach((key, mapValue) -> normalized.put(String.valueOf(key), mapValue));
        return normalized;
    }

    private List<Object> asList(Object value) {
        if (!(value instanceof List<?> rawList)) {
            return List.of();
        }
        return new ArrayList<>(rawList);
    }

    private int toInt(Object value) {
        if (value instanceof Number number) {
            return number.intValue();
        }

        if (value instanceof String text) {
            try {
                return Integer.parseInt(text.trim());
            } catch (NumberFormatException ignored) {
                return 0;
            }
        }

        return 0;
    }

    private String asString(Object value) {
        return value == null ? "" : String.valueOf(value);
    }

    private List<String> buildHabitHighlights(List<Object> habits, int limit) {
        if (habits == null || habits.isEmpty()) {
            return List.of();
        }

        List<Map<String, Object>> normalizedHabits = new ArrayList<>();
        for (Object rawHabit : habits) {
            Map<String, Object> habit = asMap(rawHabit);
            if (!habit.isEmpty()) {
                normalizedHabits.add(habit);
            }
        }

        normalizedHabits.sort((left, right) -> Integer.compare(
                toInt(right.get("completionCount")) + toInt(right.get("currentStreak")),
                toInt(left.get("completionCount")) + toInt(left.get("currentStreak"))
        ));

        List<String> highlights = new ArrayList<>();
        for (Map<String, Object> habit : normalizedHabits) {
            if (highlights.size() >= Math.max(1, limit)) {
                break;
            }

            String name = safeText(asString(habit.get("name")), "").trim();
            if (name.isBlank()) {
                name = safeText(asString(habit.get("title")), "").trim();
            }
            if (name.isBlank()) {
                continue;
            }

            int completionCount = toInt(habit.get("completionCount"));
            int streak = toInt(habit.get("currentStreak"));

            if (completionCount > 0 && streak > 0) {
                highlights.add(String.format("%s (%d completions, %d-day streak)", name, completionCount, streak));
            } else if (completionCount > 0) {
                highlights.add(String.format("%s (%d completions)", name, completionCount));
            } else if (streak > 0) {
                highlights.add(String.format("%s (%d-day streak)", name, streak));
            } else {
                highlights.add(name);
            }
        }

        return highlights;
    }

    private List<String> buildRichHabitDescriptions(List<Object> habits, int limit) {
        if (habits == null || habits.isEmpty()) {
            return List.of();
        }

        List<Map<String, Object>> normalizedHabits = new ArrayList<>();
        for (Object rawHabit : habits) {
            Map<String, Object> habit = asMap(rawHabit);
            if (!habit.isEmpty()) {
                normalizedHabits.add(habit);
            }
        }

        List<String> descriptions = new ArrayList<>();
        for (Map<String, Object> habit : normalizedHabits) {
            if (descriptions.size() >= Math.max(1, limit)) {
                break;
            }

            String title = safeText(asString(habit.get("title")), "").trim();
            if (title.isBlank()) {
                title = safeText(asString(habit.get("name")), "Untitled Habit").trim();
            }

            String description = safeText(asString(habit.get("description")), "").trim();
            String priority = safeText(asString(habit.get("priority")), "medium").toLowerCase();
            String pattern = safeText(asString(habit.get("pattern")), "").trim();
            int completionRate7d = toInt(habit.get("completionRate7d"));
            int completionRate30d = toInt(habit.get("completionRate30d"));
            int currentStreak = toInt(habit.get("currentStreak"));
            int streakTarget = toInt(habit.get("streakTarget"));
            int completionCount = toInt(habit.get("completionCount"));
            String noteToAI = safeText(asString(habit.get("noteToAI")), "").trim();
            Integer estimatedDuration = habit.get("estimatedDuration") instanceof Number
                ? ((Number) habit.get("estimatedDuration")).intValue()
                : null;

            StringBuilder habitDesc = new StringBuilder();
            habitDesc.append(title);

            // Add priority indicator
            if (!priority.isBlank() && !priority.equals("medium")) {
                habitDesc.append(" [").append(priority.toUpperCase()).append("]");
            }

            // Add description if available
            if (!description.isBlank()) {
                habitDesc.append(": ").append(description);
            }

            // Add completion stats
            List<String> stats = new ArrayList<>();
            if (completionRate7d > 0) {
                stats.add(String.format("%d%% this week", completionRate7d));
            }
            if (currentStreak > 0) {
                stats.add(String.format("%d-day streak", currentStreak));
            }
            if (completionCount > 0) {
                stats.add(String.format("%d total completions", completionCount));
            }

            if (!stats.isEmpty()) {
                habitDesc.append(" (").append(String.join(", ", stats)).append(")");
            }

            // Add pattern insight
            if (!pattern.isBlank() && !pattern.equals("not_started") && !pattern.equals("started")) {
                habitDesc.append(" — Pattern: ").append(pattern.replace("_", " "));
            }

            // Add AI note if available
            if (!noteToAI.isBlank()) {
                habitDesc.append(" | Note: ").append(noteToAI);
            }

            // Add duration hint
            if (estimatedDuration != null && estimatedDuration > 0) {
                habitDesc.append(String.format(" (~%d min)", estimatedDuration));
            }

            descriptions.add(habitDesc.toString());
        }

        return descriptions;
    }

    private int sumRecentDailyCompletions(Map<String, Object> dailyCompletionCounts, int limit) {
        if (dailyCompletionCounts == null || dailyCompletionCounts.isEmpty()) {
            return 0;
        }

        List<String> keys = new ArrayList<>(dailyCompletionCounts.keySet());
        Collections.sort(keys);

        int start = Math.max(0, keys.size() - Math.max(1, limit));
        int total = 0;
        for (int index = start; index < keys.size(); index++) {
            total += toInt(dailyCompletionCounts.get(keys.get(index)));
        }

        return total;
    }

    private List<Map<String, Object>> mapGoals(List<OnboardingRequestDTO.Goal> goals) {
        if (goals == null || goals.isEmpty()) {
            return List.of();
        }

        List<Map<String, Object>> mapped = new ArrayList<>();
        for (OnboardingRequestDTO.Goal goal : goals) {
            Map<String, Object> goalMap = new LinkedHashMap<>();
            goalMap.put("id", goal.getId());
            goalMap.put("title", goal.getTitle());
            goalMap.put("description", goal.getDescription());
            goalMap.put("category", goal.getCategory());
            goalMap.put("priority", goal.getPriority());
            goalMap.put("milestones", goal.getMilestones() != null ? goal.getMilestones() : List.of());
            goalMap.put("endDate", goal.getEndDate());
            goalMap.put("estimatedEffortHours", goal.getEstimatedEffortHours());
            goalMap.put("whyItMatters", goal.getWhyItMatters());
            if (goal.getSmartCriteria() != null) {
                goalMap.put("smartCriteria", toMapOrEmpty(goal.getSmartCriteria()));
            }
            mapped.add(goalMap);
        }

        return mapped;
    }

    private List<String> mapPreferences(List<OnboardingRequestDTO.AnswerDTO> answers) {
        if (answers == null || answers.isEmpty()) {
            return List.of();
        }

        // Preserve BOTH answer and description. Previously safeText() collapsed
        // to one (description used only as fallback) — losing the user's
        // free-form context when both fields were populated.
        return answers.stream()
                .map(answer -> {
                    String a = answer.getAnswer();
                    String d = answer.getDescription();
                    boolean hasAnswer = a != null && !a.isBlank();
                    boolean hasDetail = d != null && !d.isBlank();
                    if (hasAnswer && hasDetail) {
                        return "Answer: " + a.trim() + " | Detail: " + d.trim();
                    }
                    if (hasAnswer) {
                        return a.trim();
                    }
                    if (hasDetail) {
                        return d.trim();
                    }
                    return null;
                })
                .filter(value -> value != null && !value.isBlank())
                .toList();
    }

    private Map<String, Object> buildPreferenceProfile(
            String role,
            String preferredTone,
            List<String> priorities,
            List<Map<String, Object>> goals,
            Map<String, Object> planner,
            Map<String, Object> mentor,
            Map<String, Object> coachPreferences,
            Map<String, Object> domainPreferences) {
        Map<String, Object> profile = new LinkedHashMap<>();

        Map<String, Object> availability = asMap(planner.get("availability"));
        Map<String, Object> workHours = asMap(availability.get("workHours"));
        Map<String, Object> checkIn = asMap(availability.get("checkIn"));

        String workHoursValue = safeText(asString(workHours.get("start")), "09:00")
                + "-"
                + safeText(asString(workHours.get("end")), "17:00");
        String timezone = safeText(asString(availability.get("timezone")), "UTC");
        String checkInTime = safeText(asString(checkIn.get("preferredTime")), "09:00");
        String checkInFrequency = safeText(asString(checkIn.get("frequency")), "daily");

        List<String> productivityGoals = filterGoalTitlesByCategory(goals, List.of("career", "work", "productivity"));
        List<String> healthGoals = filterGoalTitlesByCategory(goals, List.of("health", "wellness"));
        List<String> financeGoals = filterGoalTitlesByCategory(goals, List.of("finance", "financial", "money"));

        Map<String, Object> productivity = new LinkedHashMap<>();
        productivity.put("work_hours", workHoursValue);
        productivity.put("check_in_time", checkInTime);
        productivity.put("check_in_frequency", checkInFrequency);
        productivity.put("priority_signals", priorities != null ? priorities : List.of());
        productivity.put("goals", productivityGoals);

        Map<String, Object> health = new LinkedHashMap<>();
        health.put("goals", healthGoals);
        health.put("wellness_focus", coachPreferences.getOrDefault("wellnessFocus", "balanced"));

        Map<String, Object> finance = new LinkedHashMap<>();
        finance.put("goals", financeGoals);
        finance.put("planning_priority", coachPreferences.getOrDefault("financialFocus", "budgeting"));

        Map<String, Object> journal = new LinkedHashMap<>();
        journal.put("reflection_frequency", checkInFrequency);
        journal.put("check_in_time", checkInTime);
        journal.put("coach_tone", safeText(preferredTone, "friendly"));

        Map<String, Object> general = new LinkedHashMap<>();
        general.put("role", safeText(role, "professional"));
        general.put("timezone", timezone);
        general.put("priorities", priorities != null ? priorities : List.of());
        general.put("mentor", mentor);
        general.put("preferred_tone", safeText(preferredTone, "Friendly"));
        general.put("coach_preferences", coachPreferences);

        mergeSectionOverrides(productivity, extractNestedMap(domainPreferences, "productivity"));
        mergeSectionOverrides(health, extractNestedMap(domainPreferences, "health"));
        mergeSectionOverrides(finance, extractNestedMap(domainPreferences, "finance"));
        mergeSectionOverrides(journal, extractNestedMap(domainPreferences, "journal"));
        mergeSectionOverrides(general, extractNestedMap(domainPreferences, "general"));

        profile.put("productivity", productivity);
        profile.put("health", health);
        profile.put("finance", finance);
        profile.put("journal", journal);
        profile.put("general", general);
        return profile;
    }

    private List<String> filterGoalTitlesByCategory(List<Map<String, Object>> goals, List<String> supportedCategories) {
        if (goals == null || goals.isEmpty()) {
            return List.of();
        }

        List<String> normalizedCategories = supportedCategories.stream().map(String::toLowerCase).toList();
        List<String> selected = new ArrayList<>();
        for (Map<String, Object> goal : goals) {
            String category = asString(goal.get("category")).trim().toLowerCase();
            if (!normalizedCategories.contains(category)) {
                continue;
            }
            String title = asString(goal.get("title")).trim();
            if (!title.isBlank()) {
                selected.add(title);
            }
        }
        return selected;
    }

    private void mergeSectionOverrides(Map<String, Object> target, Map<String, Object> overrides) {
        if (overrides == null || overrides.isEmpty()) {
            return;
        }
        overrides.forEach((key, value) -> {
            if (key == null || key.isBlank() || value == null) {
                return;
            }
            target.put(key, value);
        });
    }

    private Map<String, Object> extractNestedMap(Map<String, Object> source, String key) {
        if (source == null || source.isEmpty()) {
            return new LinkedHashMap<>();
        }
        return asMap(source.get(key));
    }

    private Map<String, Object> sanitizeMap(Map<String, Object> rawMap) {
        if (rawMap == null || rawMap.isEmpty()) {
            return new LinkedHashMap<>();
        }

        Map<String, Object> sanitized = new LinkedHashMap<>();
        rawMap.forEach((key, value) -> {
            if (key == null || key.isBlank() || value == null) {
                return;
            }
            sanitized.put(key, value);
        });
        return sanitized;
    }

    private boolean syncInteractionEvent(
            String agentType,
            String userInput,
            String agentResponse,
            Map<String, Object> context,
            Users user) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("agent_type", agentType);
        payload.put("user_input", userInput);
        payload.put("agent_response", agentResponse);
        payload.put("context", context != null ? context : Map.of());

        return postJson("/api/knowledge/interactions", payload, agentType, user);
    }

    private Map<String, Object> toMapOrEmpty(Object source) {
        if (source == null) {
            return new LinkedHashMap<>();
        }
        return objectMapper.convertValue(source, new TypeReference<>() {});
    }

    private String safeText(String preferred, String fallback) {
        if (preferred != null && !preferred.isBlank()) {
            return preferred;
        }
        return Objects.requireNonNullElse(fallback, "");
    }

    private List<Long> safeTagIds(TimeEntry entry, String syncAction) {
        if (entry == null) {
            return List.of();
        }

        try {
            List<Long> tagIds = entry.getTagIds();
            if (tagIds == null || tagIds.isEmpty()) {
                return List.of();
            }
            return new ArrayList<>(tagIds);
        } catch (RuntimeException ex) {
            logger.debug(
                    "Unable to extract tag_ids for time entry {} during {} sync: {}",
                    entry.getId(),
                    syncAction,
                    ex.getMessage()
            );
            return List.of();
        }
    }

    /**
     * Resolve a list of tag IDs into their names. The intelligence layer needs
     * names (semantic tokens), not numeric IDs, to build useful embeddings —
     * a tag_id of 42 is meaningless to retrieval, but "deep_work" or "client_alpha"
     * matches against natural-language queries.
     *
     * <p>Returns an empty list if tagIds is null/empty or if lookup fails. Tag IDs
     * that can't be resolved are silently dropped (rather than leaving the numeric
     * ID in the names list).
     */
    private List<String> resolveTagNames(List<Long> tagIds) {
        if (tagIds == null || tagIds.isEmpty()) {
            return List.of();
        }
        try {
            List<Tags> resolved = tagsRepository.findAllById(tagIds);
            if (resolved == null || resolved.isEmpty()) {
                return List.of();
            }
            List<String> names = new ArrayList<>(resolved.size());
            for (Tags tag : resolved) {
                String name = tag != null ? tag.getName() : null;
                if (name != null && !name.isBlank()) {
                    names.add(name);
                }
            }
            return names;
        } catch (RuntimeException ex) {
            logger.debug("Tag name resolution failed for ids {}: {}", tagIds, ex.getMessage());
            return List.of();
        }
    }
}
