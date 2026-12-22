package com.tushar.demo.timetracker.integration;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tushar.demo.timetracker.model.AgenticSyncOutboxEvent;
import com.tushar.demo.timetracker.model.AgenticSyncOutboxStatus;
import com.tushar.demo.timetracker.model.Project;
import com.tushar.demo.timetracker.model.TimeEntry;
import com.tushar.demo.timetracker.model.TimeEntryDetail;
import com.tushar.demo.timetracker.model.Users;
import com.tushar.demo.timetracker.repository.AgenticSyncOutboxRepository;
import com.tushar.demo.timetracker.repository.TimeEntryDetailRepository;
import com.tushar.demo.timetracker.repository.TimeEntryRepository;
import com.tushar.demo.timetracker.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

@Service
public class AgenticSyncOutboxService {
    private static final Logger logger = LoggerFactory.getLogger(AgenticSyncOutboxService.class);
    private static final int BACKFILL_PAGE_SIZE = 250;

    private static final String EVENT_TIME_ENTRY_SYNC = "TIME_ENTRY_SYNC";
    private static final String EVENT_TIME_ENTRY_DELETION = "TIME_ENTRY_DELETION";
    private static final String EVENT_TIME_ENTRY_CONTINUATION = "TIME_ENTRY_CONTINUATION";
    private static final String EVENT_HABIT_SNAPSHOT = "HABIT_SNAPSHOT_SYNC";
    private static final String EVENT_TASK_BOARD_SYNC = "TASK_BOARD_SYNC";
    private static final String EVENT_TASK_ENTRY_SYNC = "TASK_ENTRY_SYNC";
    private static final String EVENT_GOAL_PROGRESS_SYNC = "GOAL_PROGRESS_SYNC";

    private final AgenticSyncOutboxRepository outboxRepository;
    private final AgenticKnowledgeSyncService syncService;
    private final UserRepository userRepository;
    private final TimeEntryRepository timeEntryRepository;
    private final TimeEntryDetailRepository timeEntryDetailRepository;
    private final ObjectMapper objectMapper;

    private final boolean outboxEnabled;
    private final int workerBatchSize;
    private final int defaultMaxAttempts;
    private final long baseRetrySeconds;
    private final long maxRetrySeconds;

    public record EnqueueResult(
            boolean accepted,
            boolean queued,
            Long eventId,
            String correlationId,
            String message
    ) {
        static EnqueueResult acceptedQueued(AgenticSyncOutboxEvent event) {
            return new EnqueueResult(true, true, event.getId(), event.getCorrelationId(), "queued");
        }

        static EnqueueResult rejected(String message) {
            return new EnqueueResult(false, false, null, null, message);
        }
    }

    public record BackfillQueueResult(
            boolean configured,
            int requested,
            int scanned,
            int queued,
            int enqueueFailed,
            int skippedActive
    ) {}

    public record QueueMetrics(
            boolean enabled,
            boolean configured,
            long pending,
            long retry,
            long processing,
            long failed,
            long dead,
            long success,
            long cooldownRemainingSeconds,
            String nextAttemptAt,
            List<FailureSample> recentFailures,
            /** Why entries are waiting rather than going through, when they are waiting on the upstream. */
            String waitingReason
    ) {}

    /**
     * One failed event, in enough detail to tell someone what went wrong.
     *
     * The status endpoint only ever returned counts, so the screen could say
     * "16 failed" and nothing else — not what failed, not why, and not whether
     * trying again stood any chance. The reason was recorded on the row the
     * whole time.
     */
    public record FailureSample(String eventType, String reason, String lastAttemptAt, int attempts) {}

    private record DispatchOutcome(boolean success, boolean retryable, boolean dead, boolean outage, String message) {
        static DispatchOutcome successful() {
            return new DispatchOutcome(true, false, false, false, "success");
        }

        static DispatchOutcome retryableFailure(String message) {
            return new DispatchOutcome(false, true, false, false, message);
        }

        static DispatchOutcome permanentFailure(String message) {
            return new DispatchOutcome(false, false, false, false, message);
        }

        /** Terminal discard — entry no longer exists or operation is a no-op. Marks event DEAD, not FAILED. */
        static DispatchOutcome deadDiscard(String message) {
            return new DispatchOutcome(false, false, true, false, message);
        }

        /**
         * The upstream itself is down, overloaded or out of AI credits. Nothing
         * is wrong with the event, so it waits without using up its attempts.
         */
        static DispatchOutcome waitForUpstream(String message) {
            return new DispatchOutcome(false, true, false, true, message);
        }
    }

    /**
     * An event that has only ever waited on an outage is given up on after this
     * long, so a dead upstream cannot hold events in the queue for ever.
     */
    private static final long OUTAGE_GIVE_UP_DAYS = 14;

    /** How often to look for failed events worth another go once the upstream answers again. */
    private static final long REVIVE_INTERVAL_MILLIS = 20 * 60 * 1000L;

    private static final int REVIVE_BATCH = 500;

    private volatile long lastReviveCheckMillis = 0L;

    public AgenticSyncOutboxService(
            AgenticSyncOutboxRepository outboxRepository,
            AgenticKnowledgeSyncService syncService,
            UserRepository userRepository,
            TimeEntryRepository timeEntryRepository,
            TimeEntryDetailRepository timeEntryDetailRepository,
            @Value("${agentic.sync.outbox.enabled:true}") boolean outboxEnabled,
            @Value("${agentic.sync.outbox.batch-size:25}") int workerBatchSize,
            @Value("${agentic.sync.outbox.max-attempts:8}") int defaultMaxAttempts,
            @Value("${agentic.sync.outbox.base-retry-seconds:30}") long baseRetrySeconds,
            @Value("${agentic.sync.outbox.max-retry-seconds:900}") long maxRetrySeconds) {
        this.outboxRepository = outboxRepository;
        this.syncService = syncService;
        this.userRepository = userRepository;
        this.timeEntryRepository = timeEntryRepository;
        this.timeEntryDetailRepository = timeEntryDetailRepository;
        this.objectMapper = new ObjectMapper();
        this.outboxEnabled = outboxEnabled;
        this.workerBatchSize = Math.max(1, workerBatchSize);
        this.defaultMaxAttempts = Math.max(1, defaultMaxAttempts);
        this.baseRetrySeconds = Math.max(1L, baseRetrySeconds);
        this.maxRetrySeconds = Math.max(this.baseRetrySeconds, maxRetrySeconds);
    }

    public EnqueueResult enqueueTimeEntrySync(TimeEntry entry, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (entry == null || entry.getId() == null || user == null || user.getId() == null) {
            return EnqueueResult.rejected("Time entry event is missing required identifiers");
        }

        if (entry.getEndTime() == null) {
            return EnqueueResult.rejected("Running timers are not queued for Agentic sync");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("timeEntryId", entry.getId());
        payload.put("sourceAction", normalizeSourceAction(sourceAction));

        // Bug 6: snapshot TimeEntryDetail fields at enqueue time so retries see consistent data
        Map<String, Object> detailSnapshot = serializeTimeEntryDetailSnapshot(entry.getId());
        if (!detailSnapshot.isEmpty()) {
            payload.put("detail", detailSnapshot);
        }

        return enqueueEvent(EVENT_TIME_ENTRY_SYNC, payload, user);
    }

    public EnqueueResult enqueueTaskBoardSync(String tasksJson, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (user == null || user.getId() == null) {
            return EnqueueResult.rejected("Task board sync event is missing user identity");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("tasksJson", tasksJson != null ? tasksJson : "[]");
        payload.put("sourceAction", normalizeSourceAction(sourceAction));
        payload.put("capturedAt", LocalDateTime.now().toString());

        return enqueueEvent(EVENT_TASK_BOARD_SYNC, payload, user);
    }

    /**
     * Enqueue a per-task sync (one Pinecone vector per task). Complements the
     * existing {@link #enqueueTaskBoardSync} which sends the whole board as a
     * single snapshot — per-task vectors enable richer semantic retrieval
     * (e.g. "what tasks am I avoiding?").
     */
    public EnqueueResult enqueueTaskEntrySync(Map<String, Object> task, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (task == null || task.isEmpty() || user == null || user.getId() == null) {
            return EnqueueResult.rejected("Task entry payload is empty or missing user context");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("task", task);
        payload.put("sourceAction", normalizeSourceAction(sourceAction));
        payload.put("capturedAt", LocalDateTime.now().toString());

        return enqueueEvent(EVENT_TASK_ENTRY_SYNC, payload, user);
    }

    public EnqueueResult enqueueGoalProgressSync(Map<String, Object> goalSnapshot, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (goalSnapshot == null || goalSnapshot.isEmpty() || user == null || user.getId() == null) {
            return EnqueueResult.rejected("Goal progress payload is empty or missing user context");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("goal", goalSnapshot);
        payload.put("sourceAction", normalizeSourceAction(sourceAction));

        return enqueueEvent(EVENT_GOAL_PROGRESS_SYNC, payload, user);
    }

    public EnqueueResult enqueueTimeEntryDeletion(TimeEntry entry, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (entry == null || entry.getId() == null || user == null || user.getId() == null) {
            return EnqueueResult.rejected("Time entry deletion event is missing required identifiers");
        }

        // Cancel any pending TIME_ENTRY_SYNC events for this entry — they would fail with
        // "no longer exists" anyway, and we're about to queue a deletion event instead.
        cancelPendingSyncEventsForEntry(entry.getId(), user.getId());

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("sourceAction", normalizeSourceAction(sourceAction));
        payload.put("entry", serializeTimeEntrySnapshot(entry));

        return enqueueEvent(EVENT_TIME_ENTRY_DELETION, payload, user);
    }

    /**
     * Marks all PENDING/RETRY TIME_ENTRY_SYNC outbox events for the given entry as DEAD.
     * Called before queueing a TIME_ENTRY_DELETION so stale sync events don't pile up.
     */
    private void cancelPendingSyncEventsForEntry(Long entryId, Long userId) {
        try {
            // The payload JSON always contains the timeEntryId value; a substring match is sufficient.
            String fragment = "\"timeEntryId\":" + entryId;
            List<AgenticSyncOutboxEvent> staleEvents =
                    outboxRepository.findActiveSyncEventsForEntry(userId, fragment);
            if (staleEvents.isEmpty()) {
                return;
            }
            for (AgenticSyncOutboxEvent stale : staleEvents) {
                stale.setStatus(AgenticSyncOutboxStatus.DEAD);
                stale.setLastError("Entry deleted — superseded by TIME_ENTRY_DELETION event");
            }
            outboxRepository.saveAll(staleEvents);
            logger.info(
                    "Cancelled {} pending TIME_ENTRY_SYNC event(s) for deleted entry={} userId={}",
                    staleEvents.size(), entryId, userId
            );
        } catch (Exception e) {
            // Non-fatal — the deletion event is still enqueued; stale sync events will self-discard on dispatch.
            logger.warn("Could not cancel pending sync events for entry={}: {}", entryId, e.getMessage());
        }
    }

    public EnqueueResult enqueueTimeEntryContinuation(TimeEntry sourceEntry, TimeEntry continuedEntry, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (sourceEntry == null || sourceEntry.getId() == null || continuedEntry == null || continuedEntry.getId() == null) {
            return EnqueueResult.rejected("Continuation event is missing source or continued entry identifiers");
        }

        if (user == null || user.getId() == null) {
            return EnqueueResult.rejected("Continuation event is missing user identity");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("sourceEntryId", sourceEntry.getId());
        payload.put("continuedEntryId", continuedEntry.getId());
        payload.put("sourceAction", normalizeSourceAction(sourceAction));

        return enqueueEvent(EVENT_TIME_ENTRY_CONTINUATION, payload, user);
    }

    public EnqueueResult enqueueHabitSnapshot(Map<String, Object> habitSnapshot, Users user, String sourceAction) {
        if (!isQueueConfigured()) {
            return EnqueueResult.rejected("Agentic sync is not configured");
        }

        if (habitSnapshot == null || habitSnapshot.isEmpty() || user == null || user.getId() == null) {
            return EnqueueResult.rejected("Habit snapshot payload is empty or missing user context");
        }

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("snapshot", habitSnapshot);
        payload.put("sourceAction", normalizeSourceAction(sourceAction));

        return enqueueEvent(EVENT_HABIT_SNAPSHOT, payload, user);
    }

    public BackfillQueueResult enqueueHistoricalTimeEntries(Users user, int maxEntries) {
        return enqueueHistoricalTimeEntries(user, maxEntries, false);
    }

    /**
     * Queue historical time entries for re-sync.
     *
     * @param force ignore the incremental cursor and re-push the full history.
     *              The cursor exists so a spin-down cycle does not re-queue
     *              everything, but that also means a change to what we store
     *              per entry can never reach entries already synced. After such
     *              a change there has to be a way to push them again.
     */
    public BackfillQueueResult enqueueHistoricalTimeEntries(Users user, int maxEntries, boolean force) {
        if (!isQueueConfigured() || user == null || user.getId() == null) {
            return new BackfillQueueResult(false, Math.max(0, maxEntries), 0, 0, 0, 0);
        }

        // Use cursor to limit backfill to entries newer than the last known horizon.
        // Avoids re-queuing the entire history on every Agentic_lyf spin-down cycle.
        Instant lastBackfillAt = force ? null : user.getAgenticLastBackfillAt();
        LocalDateTime horizon = lastBackfillAt != null
                ? LocalDateTime.ofInstant(lastBackfillAt.minusSeconds(3600L), ZoneOffset.UTC)
                : LocalDateTime.now(ZoneOffset.UTC).minusDays(30L);

        int requested;
        if (maxEntries > 0) {
            requested = maxEntries;
        } else {
            long count = lastBackfillAt != null
                    ? timeEntryRepository.countByUserIdAndStartTimeAfter(user.getId(), horizon)
                    : timeEntryRepository.countByUserId(user.getId());
            requested = (int) Math.min(Integer.MAX_VALUE, count);
        }

        int scanned = 0;
        int queued = 0;
        int enqueueFailed = 0;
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

                EnqueueResult enqueueResult = enqueueTimeEntrySync(entry, user, "backfill_time_entry");
                if (enqueueResult.accepted()) {
                    queued += 1;
                    if (entry.getStartTime() != null &&
                            (mostRecentStartTime == null || entry.getStartTime().isAfter(mostRecentStartTime))) {
                        mostRecentStartTime = entry.getStartTime();
                    }
                } else {
                    enqueueFailed += 1;
                }
            }

            offset += batch.size();
            if (batch.size() < batchLimit) {
                break;
            }
        }

        // Advance the persistent cursor so the next backfill is incremental.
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
                "Queued Agentic backfill for user={} horizon={} requested={} scanned={} queued={} failed={} skipped_active={}",
                user.getEmail(),
                horizon,
                requested,
                scanned,
                queued,
                enqueueFailed,
                skippedActive
        );

        return new BackfillQueueResult(true, requested, scanned, queued, enqueueFailed, skippedActive);
    }

    @Scheduled(fixedDelayString = "${agentic.sync.outbox.poll-interval-ms:3000}")
    public void processPendingEvents() {
        if (!outboxEnabled || !syncService.isConfiguredForSync()) {
            return;
        }

        // While the upstream is in cooldown nothing here can be dispatched, so
        // querying for due events every three seconds only borrows a pooled
        // connection to throw the answer away. When Agentic is down — which is
        // exactly when this cooldown is set — that poll competes with real
        // requests for a ten-connection pool.
        long cooldownRemaining = syncService.getUpstreamCooldownRemainingSeconds();
        if (cooldownRemaining > 0) {
            logger.debug(
                    "Skipping outbox poll — upstream cooldown has {}s remaining",
                    cooldownRemaining
            );
            return;
        }

        LocalDateTime now = LocalDateTime.now();
        List<AgenticSyncOutboxEvent> dueEvents = outboxRepository
                .findByStatusInAndNextAttemptAtLessThanEqualOrderByNextAttemptAtAsc(
                        List.of(AgenticSyncOutboxStatus.PENDING, AgenticSyncOutboxStatus.RETRY),
                        now,
                        PageRequest.of(0, workerBatchSize)
                );

        if (dueEvents.isEmpty()) {
            reviveFailedAfterOutage();
            return;
        }

        // Agentic sleeps when idle and takes the better part of a minute to
        // get up — longer than a single request will wait. Sending the batch
        // at a sleeping server meant every event in it timed out and landed in
        // FAILED, for no reason to do with the event. Wake it once, then send.
        if (!syncService.ensureUpstreamAwake()) {
            logger.info(
                    "Leaving {} event(s) queued — Agentic did not answer the wake-up",
                    dueEvents.size()
            );
            return;
        }

        for (AgenticSyncOutboxEvent event : dueEvents) {
            processEvent(event);
            // An outage fails every event the same way. Once one has hit it,
            // sending the rest of the batch only spends their time and the
            // upstream's; they go when the cooldown ends.
            if (syncService.getUpstreamCooldownRemainingSeconds() > 0) {
                break;
            }
        }
    }

    /**
     * Give failed events another go once the upstream is answering again.
     *
     * Events used to fail for good when the upstream was down for longer than
     * their retries lasted: Agentic running out of AI credits for an evening
     * left 156 entries failed, and they stayed failed after it was topped up
     * until someone pressed Try again. Events that failed because of an
     * outage now wait instead, so this mainly picks up ones that failed before
     * that, or failed on reasons that only an outage gives.
     */
    private void reviveFailedAfterOutage() {
        long nowMillis = System.currentTimeMillis();
        if (nowMillis - lastReviveCheckMillis < REVIVE_INTERVAL_MILLIS) {
            return;
        }
        lastReviveCheckMillis = nowMillis;

        try {
            List<AgenticSyncOutboxEvent> revivable = outboxRepository
                    .findByStatusOrderByUpdatedAtDesc(AgenticSyncOutboxStatus.FAILED, PageRequest.of(0, REVIVE_BATCH))
                    .stream()
                    .filter(event -> isOutageReason(event.getLastError()))
                    .filter(event -> event.getCreatedAt() == null
                            || event.getCreatedAt().isAfter(LocalDateTime.now().minusDays(OUTAGE_GIVE_UP_DAYS)))
                    .toList();
            if (revivable.isEmpty() || !syncService.ensureUpstreamAwake()) {
                return;
            }

            LocalDateTime now = LocalDateTime.now();
            for (AgenticSyncOutboxEvent event : revivable) {
                event.setStatus(AgenticSyncOutboxStatus.RETRY);
                event.setAttemptCount(0);
                event.setNextAttemptAt(now);
            }
            outboxRepository.saveAll(revivable);
            logger.info("Re-queued {} event(s) that failed while Agentic was unavailable", revivable.size());
        } catch (Exception e) {
            logger.warn("Could not re-queue failed outbox events: {}", e.getMessage());
        }
    }

    /**
     * Reasons that say the upstream was unavailable rather than that the event
     * was wrong. "returned false" is what every failure recorded before reasons
     * were kept; nothing records it now.
     */
    private boolean isOutageReason(String lastError) {
        if (lastError == null || lastError.isBlank()) {
            return true;
        }
        String lower = lastError.toLowerCase(java.util.Locale.ROOT);
        return lower.contains(" returned false")
                || lower.contains("cooldown active")
                || lower.contains("could not reach your alter ego")
                || lower.contains("out of credits");
    }

    /**
     * The queue as one person sees it. These counts used to be for every user
     * at once, so anyone signed in saw (and could retry or discard) everyone
     * else's stuck entries.
     */
    public QueueMetrics getQueueMetrics(Long userId) {
        Optional<AgenticSyncOutboxEvent> nextPending = outboxRepository.findFirstByUserIdAndStatusInOrderByNextAttemptAtAsc(
                userId,
                List.of(AgenticSyncOutboxStatus.PENDING, AgenticSyncOutboxStatus.RETRY, AgenticSyncOutboxStatus.PROCESSING)
        );
        String waitingReason = outboxRepository
                .findByUserIdAndStatusOrderByUpdatedAtDesc(userId, AgenticSyncOutboxStatus.RETRY, PageRequest.of(0, 1))
                .stream()
                // Stream.findFirst throws on a null element, and a retried event has its error cleared.
                .map(AgenticSyncOutboxEvent::getLastError)
                .filter(error -> error != null && !error.isBlank())
                .map(this::summariseError)
                .findFirst()
                .orElse(null);

        return new QueueMetrics(
                outboxEnabled,
                syncService.isConfiguredForSync(),
                outboxRepository.countByUserIdAndStatus(userId, AgenticSyncOutboxStatus.PENDING),
                outboxRepository.countByUserIdAndStatus(userId, AgenticSyncOutboxStatus.RETRY),
                outboxRepository.countByUserIdAndStatus(userId, AgenticSyncOutboxStatus.PROCESSING),
                // DEAD events are terminal no-ops and must NOT inflate the failed count shown in the UI.
                outboxRepository.countByUserIdAndStatus(userId, AgenticSyncOutboxStatus.FAILED),
                outboxRepository.countByUserIdAndStatus(userId, AgenticSyncOutboxStatus.DEAD),
                outboxRepository.countByUserIdAndStatus(userId, AgenticSyncOutboxStatus.SUCCESS),
                syncService.getUpstreamCooldownRemainingSeconds(),
                nextPending.map(event -> event.getNextAttemptAt().toString()).orElse(null),
                recentFailureSamples(userId),
                waitingReason
        );
    }

    /**
     * Marks FAILED outbox events older than {@code olderThanHours} hours as DEAD.
     * This is a manual cleanup operation exposed via the admin endpoint so operators can
     * clear stuck events without direct DB access.
     *
     * @param olderThanHours events created before (now - olderThanHours) are eligible; minimum 1
     * @return number of events transitioned to DEAD
     */
    public int discardStaleEvents(Long userId, int olderThanHours) {
        int hours = Math.max(1, olderThanHours);
        LocalDateTime cutoff = LocalDateTime.now().minusHours(hours);
        List<AgenticSyncOutboxEvent> stale = outboxRepository.findByUserIdAndStatusAndCreatedAtBefore(
                userId, AgenticSyncOutboxStatus.FAILED, cutoff);
        if (stale.isEmpty()) {
            return 0;
        }
        for (AgenticSyncOutboxEvent event : stale) {
            event.setStatus(AgenticSyncOutboxStatus.DEAD);
            event.setLastError(
                    (event.getLastError() != null ? event.getLastError() + " | " : "")
                    + "Manually discarded after " + hours + "h stale threshold"
            );
        }
        outboxRepository.saveAll(stale);
        logger.info("Discarded {} stale FAILED outbox events older than {}h", stale.size(), hours);
        return stale.size();
    }

    /**
     * A few of the most recent failures, with the reason each one gave.
     *
     * Three is enough to tell someone what kind of thing is failing without
     * turning the screen into a log viewer, and the reasons on a stuck queue
     * are nearly always the same one repeated.
     */
    private List<FailureSample> recentFailureSamples(Long userId) {
        try {
            return outboxRepository
                    .findByUserIdAndStatusOrderByUpdatedAtDesc(userId, AgenticSyncOutboxStatus.FAILED, PageRequest.of(0, 3))
                    .stream()
                    .map(event -> new FailureSample(
                            event.getEventType(),
                            summariseError(event.getLastError()),
                            event.getLastAttemptAt() != null ? event.getLastAttemptAt().toString() : null,
                            event.getAttemptCount()
                    ))
                    .toList();
        } catch (Exception e) {
            logger.debug("Could not read failure samples: {}", e.getMessage());
            return List.of();
        }
    }

    /** The reason, short enough to read and without the stack behind it. */
    private String summariseError(String lastError) {
        if (lastError == null || lastError.isBlank()) {
            return "No reason was recorded";
        }
        String firstLine = lastError.split("\\R", 2)[0].trim();
        return firstLine.length() > 180 ? firstLine.substring(0, 177) + "..." : firstLine;
    }

    public int retryFailedEvents(Long userId, int limit) {
        int boundedLimit = Math.max(1, Math.min(limit, 1000));
        // Retry used to re-queue straight into a sleeping upstream, time out
        // again and put everything back into FAILED — which is why pressing it
        // never moved the number.
        syncService.ensureUpstreamAwake();
        List<AgenticSyncOutboxEvent> failedEvents = outboxRepository.findByUserIdAndStatusOrderByUpdatedAtDesc(
                userId,
                AgenticSyncOutboxStatus.FAILED,
                PageRequest.of(0, boundedLimit)
        );

        if (failedEvents.isEmpty()) {
            return 0;
        }

        LocalDateTime now = LocalDateTime.now();
        for (AgenticSyncOutboxEvent event : failedEvents) {
            event.setStatus(AgenticSyncOutboxStatus.RETRY);
            event.setAttemptCount(0);
            event.setLastError(null);
            event.setNextAttemptAt(now);
        }

        outboxRepository.saveAll(failedEvents);
        return failedEvents.size();
    }

    private EnqueueResult enqueueEvent(String eventType, Map<String, Object> payload, Users user) {
        if (!outboxEnabled) {
            DispatchOutcome immediateOutcome = dispatch(eventType, payload, user);
            if (immediateOutcome.success()) {
                return new EnqueueResult(true, false, null, null, "dispatched-inline");
            }
            return EnqueueResult.rejected(immediateOutcome.message());
        }

        try {
            AgenticSyncOutboxEvent event = new AgenticSyncOutboxEvent();
            event.setUserId(user.getId());
            event.setEventType(eventType);
            event.setPayloadJson(objectMapper.writeValueAsString(payload));
            event.setCorrelationId(buildCorrelationId(eventType, user.getId()));
            event.setStatus(AgenticSyncOutboxStatus.PENDING);
            event.setAttemptCount(0);
            event.setMaxAttempts(defaultMaxAttempts);
            event.setNextAttemptAt(LocalDateTime.now());

            AgenticSyncOutboxEvent savedEvent = outboxRepository.save(event);
            logger.info(
                    "Queued Agentic sync event type={} eventId={} correlationId={} userId={}",
                    eventType,
                    savedEvent.getId(),
                    savedEvent.getCorrelationId(),
                    user.getId()
            );
            return EnqueueResult.acceptedQueued(savedEvent);
        } catch (Exception e) {
            logger.error("Failed to enqueue Agentic outbox event type={} userId={}: {}", eventType, user.getId(), e.getMessage(), e);
            return EnqueueResult.rejected("Failed to enqueue Agentic sync event");
        }
    }

    private void processEvent(AgenticSyncOutboxEvent event) {
        LocalDateTime now = LocalDateTime.now();
        int nextAttempt = event.getAttemptCount() + 1;

        event.setStatus(AgenticSyncOutboxStatus.PROCESSING);
        event.setAttemptCount(nextAttempt);
        event.setLastAttemptAt(now);
        outboxRepository.save(event);

        Optional<Users> userOpt = userRepository.findById(event.getUserId());
        if (userOpt.isEmpty()) {
            markFailed(event, "User not found for queued event");
            return;
        }

        Map<String, Object> payload;
        try {
            payload = objectMapper.readValue(event.getPayloadJson(), new TypeReference<>() {});
        } catch (Exception e) {
            markFailed(event, "Payload parse error: " + e.getMessage());
            return;
        }

        DispatchOutcome outcome = dispatch(event.getEventType(), payload, userOpt.get());
        if (outcome.success()) {
            event.setStatus(AgenticSyncOutboxStatus.SUCCESS);
            event.setLastError(null);
            outboxRepository.save(event);
            return;
        }

        if (outcome.dead()) {
            markDead(event, outcome.message());
            return;
        }

        if (outcome.outage()) {
            waitOutOutage(event, outcome.message());
            return;
        }

        int maxAttempts = Math.max(1, event.getMaxAttempts());
        if (!outcome.retryable() || nextAttempt >= maxAttempts) {
            // TIME_ENTRY_DELETION events that exhaust retries are treated as terminal no-ops:
            // if the remote never acknowledged the deletion it either never had the entry or is
            // persistently unavailable — either way there is nothing actionable left to retry.
            if (EVENT_TIME_ENTRY_DELETION.equals(event.getEventType())) {
                markDead(event, "remote entry not found — discarded");
            } else {
                markFailed(event, outcome.message());
            }
            return;
        }

        long retryDelaySeconds = computeRetryDelaySeconds(nextAttempt);
        long cooldownRemaining = syncService.getUpstreamCooldownRemainingSeconds();
        retryDelaySeconds = Math.max(retryDelaySeconds, cooldownRemaining);

        event.setStatus(AgenticSyncOutboxStatus.RETRY);
        event.setLastError(outcome.message());
        event.setNextAttemptAt(LocalDateTime.now().plusSeconds(retryDelaySeconds));
        outboxRepository.save(event);

        logger.warn(
                "Agentic outbox retry scheduled eventId={} correlationId={} attempt={} nextIn={}s reason={}",
                event.getId(),
                event.getCorrelationId(),
                nextAttempt,
                retryDelaySeconds,
                outcome.message()
        );
    }

    private DispatchOutcome dispatch(String eventType, Map<String, Object> payload, Users user) {
        // A reason left over from an earlier call must not be read as this one's.
        syncService.takeLastFailure();
        try {
            return switch (eventType) {
                case EVENT_TIME_ENTRY_SYNC -> dispatchTimeEntrySync(payload, user);
                case EVENT_TIME_ENTRY_DELETION -> dispatchTimeEntryDeletion(payload, user);
                case EVENT_TIME_ENTRY_CONTINUATION -> dispatchTimeEntryContinuation(payload, user);
                case EVENT_HABIT_SNAPSHOT -> dispatchHabitSnapshot(payload, user);
                case EVENT_TASK_BOARD_SYNC -> dispatchTaskBoardSync(payload, user);
                case EVENT_TASK_ENTRY_SYNC -> dispatchTaskEntrySync(payload, user);
                case EVENT_GOAL_PROGRESS_SYNC -> dispatchGoalProgressSync(payload, user);
                // An event type this build does not know about will not become
                // known by being retried.
                default -> DispatchOutcome.deadDiscard("Unsupported outbox event type: " + eventType);
            };
        } catch (Exception e) {
            return DispatchOutcome.retryableFailure("Something went wrong sending this: " + e.getMessage());
        }
    }

    private DispatchOutcome dispatchTimeEntrySync(Map<String, Object> payload, Users user) {
        Long timeEntryId = toLong(payload.get("timeEntryId"));
        if (timeEntryId == null) {
            return DispatchOutcome.permanentFailure("timeEntryId is missing");
        }

        Optional<TimeEntry> entryOpt = timeEntryRepository.findById(timeEntryId);
        if (entryOpt.isEmpty()) {
            // Entry was deleted after this outbox event was queued — discard immediately, nothing to sync.
            return DispatchOutcome.deadDiscard("Time entry " + timeEntryId + " no longer exists — discarded");
        }

        String sourceAction = asText(payload.get("sourceAction"), "outbox_time_entry");
        // Bug 6: pass the snapshot of detail fields (focusScore/energyScore/blockers/contextNotes/linkedGoal/aiDetail)
        // captured at enqueue time so a later detail edit doesn't overwrite the historical record on retry.
        Map<String, Object> detailSnapshot = asMap(payload.get("detail"));
        boolean synced = syncService.syncTimeEntry(
                entryOpt.get(),
                user,
                sourceAction,
                detailSnapshot.isEmpty() ? null : detailSnapshot
        );
        return synced
                ? DispatchOutcome.successful()
                : failedSync("syncTimeEntry");
    }

    private DispatchOutcome dispatchTaskBoardSync(Map<String, Object> payload, Users user) {
        String tasksJson = asText(payload.get("tasksJson"), "[]");
        String sourceAction = asText(payload.get("sourceAction"), "outbox_task_board_snapshot");
        String capturedAt = asText(payload.get("capturedAt"), LocalDateTime.now().toString());
        boolean synced = syncService.syncTaskBoard(user, tasksJson, capturedAt, sourceAction);
        return synced
                ? DispatchOutcome.successful()
                : failedSync("syncTaskBoard");
    }

    private DispatchOutcome dispatchTaskEntrySync(Map<String, Object> payload, Users user) {
        Map<String, Object> task = asMap(payload.get("task"));
        if (task.isEmpty()) {
            return DispatchOutcome.permanentFailure("Task entry payload is empty");
        }
        String sourceAction = asText(payload.get("sourceAction"), "outbox_task_entry");
        String capturedAt = asText(payload.get("capturedAt"), LocalDateTime.now().toString());
        boolean synced = syncService.syncTask(user, task, capturedAt, sourceAction);
        return synced
                ? DispatchOutcome.successful()
                : failedSync("syncTask");
    }

    private DispatchOutcome dispatchGoalProgressSync(Map<String, Object> payload, Users user) {
        Map<String, Object> goalSnapshot = asMap(payload.get("goal"));
        if (goalSnapshot.isEmpty()) {
            return DispatchOutcome.permanentFailure("Goal progress payload is empty");
        }

        String sourceAction = asText(payload.get("sourceAction"), "outbox_goal_progress");
        boolean synced = syncService.syncGoalProgress(goalSnapshot, user, sourceAction);
        return synced
                ? DispatchOutcome.successful()
                : failedSync("syncGoalProgress");
    }

    private DispatchOutcome dispatchTimeEntryDeletion(Map<String, Object> payload, Users user) {
        Map<String, Object> snapshot = asMap(payload.get("entry"));
        if (snapshot.isEmpty()) {
            return DispatchOutcome.permanentFailure("Deletion snapshot is missing");
        }

        TimeEntry entry = deserializeTimeEntrySnapshot(snapshot);
        if (entry.getId() == null) {
            return DispatchOutcome.permanentFailure("Deletion snapshot has no entry id");
        }
        String sourceAction = asText(payload.get("sourceAction"), "outbox_delete_time_entry");
        boolean synced = syncService.syncTimeEntryDeletion(entry, user, sourceAction);
        if (synced) {
            return DispatchOutcome.successful();
        }
        // syncTimeEntryDeletion returns false when the remote returned a non-2xx status
        // that wasn't a 404. Treat as retryable on first attempts; after exhausting retries
        // the normal max-attempts path will mark it FAILED. The no-op 404 case is handled
        // inside AgenticKnowledgeSyncService and returns true (so we never reach here for it).
        return failedSync("syncTimeEntryDeletion");
    }

    private DispatchOutcome dispatchTimeEntryContinuation(Map<String, Object> payload, Users user) {
        Long sourceEntryId = toLong(payload.get("sourceEntryId"));
        Long continuedEntryId = toLong(payload.get("continuedEntryId"));
        if (sourceEntryId == null || continuedEntryId == null) {
            // A payload with no ids in it will never gain any.
            return DispatchOutcome.deadDiscard("This was queued without the entries it refers to");
        }

        Optional<TimeEntry> sourceOpt = timeEntryRepository.findById(sourceEntryId);
        Optional<TimeEntry> continuedOpt = timeEntryRepository.findById(continuedEntryId);

        if (sourceOpt.isEmpty() || continuedOpt.isEmpty()) {
            // Nothing to sync and nothing that retrying can change: the
            // entries this refers to are gone. Marked FAILED, this sat in the
            // count for ever and the screen kept offering a Retry that could
            // not possibly work.
            return DispatchOutcome.deadDiscard("The entries this refers to no longer exist");
        }

        String sourceAction = asText(payload.get("sourceAction"), "outbox_continue_time_entry");
        boolean synced = syncService.syncTimeEntryContinuation(sourceOpt.get(), continuedOpt.get(), user, sourceAction);
        return synced
            ? DispatchOutcome.successful()
            : failedSync("syncTimeEntryContinuation");
    }

    private DispatchOutcome dispatchHabitSnapshot(Map<String, Object> payload, Users user) {
        Map<String, Object> snapshot = asMap(payload.get("snapshot"));
        if (snapshot.isEmpty()) {
            return DispatchOutcome.permanentFailure("Habit snapshot payload is empty");
        }

        String sourceAction = asText(payload.get("sourceAction"), "outbox_habit_snapshot");
        boolean synced = syncService.syncHabitSnapshot(snapshot, user, sourceAction);
        return synced
            ? DispatchOutcome.successful()
            : failedSync("syncHabitSnapshot");
    }

    /**
     * Hold an event back until the upstream is up again, without counting the
     * attempt against it. Eight attempts spread over three quarters of an hour
     * are plenty for a bad event, and nowhere near long enough for an outage.
     */
    private void waitOutOutage(AgenticSyncOutboxEvent event, String reason) {
        LocalDateTime createdAt = event.getCreatedAt();
        if (createdAt != null && createdAt.isBefore(LocalDateTime.now().minusDays(OUTAGE_GIVE_UP_DAYS))) {
            markFailed(event, "Gave up after " + OUTAGE_GIVE_UP_DAYS + " days of waiting. " + reason);
            return;
        }

        event.setAttemptCount(Math.max(0, event.getAttemptCount() - 1));
        long waitSeconds = Math.max(baseRetrySeconds, syncService.getUpstreamCooldownRemainingSeconds());
        event.setStatus(AgenticSyncOutboxStatus.RETRY);
        event.setLastError(reason);
        event.setNextAttemptAt(LocalDateTime.now().plusSeconds(waitSeconds));
        outboxRepository.save(event);

        logger.warn(
                "Agentic outbox event waiting on upstream eventId={} correlationId={} nextIn={}s reason={}",
                event.getId(),
                event.getCorrelationId(),
                waitSeconds,
                reason
        );
    }

    /** What a sync that answered false actually ran into, as the sync service recorded it. */
    private DispatchOutcome failedSync(String what) {
        AgenticKnowledgeSyncService.SyncFailure failure = syncService.takeLastFailure();
        if (failure == null || failure.reason() == null || failure.reason().isBlank()) {
            return DispatchOutcome.retryableFailure("Your alter ego did not accept this (" + what + ")");
        }
        return failure.outage()
                ? DispatchOutcome.waitForUpstream(failure.reason())
                : DispatchOutcome.retryableFailure(failure.reason());
    }

    private void markFailed(AgenticSyncOutboxEvent event, String reason) {
        event.setStatus(AgenticSyncOutboxStatus.FAILED);
        event.setLastError(reason);
        outboxRepository.save(event);

        logger.error(
                "Agentic outbox event failed eventId={} correlationId={} attempts={} reason={}",
                event.getId(),
                event.getCorrelationId(),
                event.getAttemptCount(),
                reason
        );
    }

    private void markDead(AgenticSyncOutboxEvent event, String reason) {
        event.setStatus(AgenticSyncOutboxStatus.DEAD);
        event.setLastError(reason);
        outboxRepository.save(event);

        logger.info(
                "Agentic outbox event discarded (DEAD) eventId={} correlationId={} reason={}",
                event.getId(),
                event.getCorrelationId(),
                reason
        );
    }

    private String normalizeSourceAction(String sourceAction) {
        String normalized = asText(sourceAction, "unknown_action");
        return normalized.isBlank() ? "unknown_action" : normalized;
    }

    private String buildCorrelationId(String eventType, Long userId) {
        return eventType + ":" + userId + ":" + System.currentTimeMillis();
    }

    private long computeRetryDelaySeconds(int attempt) {
        long exponential = baseRetrySeconds * (1L << Math.min(10, Math.max(0, attempt - 1)));
        return Math.max(baseRetrySeconds, Math.min(maxRetrySeconds, exponential));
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

    private boolean isQueueConfigured() {
        return syncService.isConfiguredForSync();
    }

    private Map<String, Object> serializeTimeEntryDetailSnapshot(Long timeEntryId) {
        if (timeEntryId == null) {
            return Map.of();
        }
        try {
            Optional<TimeEntryDetail> detailOpt = timeEntryDetailRepository.findByTimeEntryId(timeEntryId);
            if (detailOpt.isEmpty()) {
                return Map.of();
            }
            TimeEntryDetail detail = detailOpt.get();
            Map<String, Object> snapshot = new LinkedHashMap<>();
            snapshot.put("priority", detail.getPriority());
            snapshot.put("focusScore", detail.getFocusScore());
            snapshot.put("energyScore", detail.getEnergyScore());
            snapshot.put("blockers", detail.getBlockers());
            snapshot.put("contextNotes", detail.getContextNotes());
            snapshot.put("linkedGoal", detail.getLinkedGoal());
            snapshot.put("aiDetail", detail.getAiDetail());
            return snapshot;
        } catch (Exception e) {
            logger.warn("Unable to capture TimeEntryDetail snapshot for entry {}: {}", timeEntryId, e.getMessage());
            return Map.of();
        }
    }

    private Map<String, Object> serializeTimeEntrySnapshot(TimeEntry entry) {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("id", entry.getId());
        snapshot.put("description", entry.getDescription());
        snapshot.put("startTime", entry.getStartTime() != null ? entry.getStartTime().toString() : null);
        snapshot.put("endTime", entry.getEndTime() != null ? entry.getEndTime().toString() : null);
        snapshot.put("duration", entry.getDuration());
        // Tag IDs are a lazy collection — accessing it outside the original
        // Hibernate session throws LazyInitializationException, which previously
        // killed the deletion path entirely. Try the access, fall back to an
        // empty list if the session is gone (delete payload doesn't strictly
        // need tag IDs since the row is already gone in Agentic_Lyf as well).
        List<Long> tagIds = List.of();
        try {
            List<Long> live = entry.getTagIds();
            if (live != null) {
                tagIds = new ArrayList<>(live);
            }
        } catch (org.hibernate.LazyInitializationException lazy) {
            logger.debug("Tag IDs not available for entry {} during serialize (session closed); using empty list", entry.getId());
        } catch (RuntimeException ex) {
            logger.debug("Unexpected tag IDs access failure for entry {}: {}", entry.getId(), ex.getMessage());
        }
        snapshot.put("tagIds", tagIds);
        snapshot.put("billable", entry.isBillable());
        snapshot.put("positionTop", entry.getPositionTop());
        snapshot.put("positionLeft", entry.getPositionLeft());
        try {
            if (entry.getProject() != null) {
                snapshot.put("projectId", entry.getProject().getId());
                snapshot.put("projectName", entry.getProject().getName());
            }
        } catch (org.hibernate.LazyInitializationException lazy) {
            logger.debug("Project not available for entry {} during serialize (session closed)", entry.getId());
        }
        return snapshot;
    }

    TimeEntry deserializeTimeEntrySnapshot(Map<String, Object> snapshot) {
        TimeEntry entry = new TimeEntry();
        // The id is what tells Agentic which entry to remove. It used to be
        // left out here, and syncTimeEntryDeletion gives up on an entry with
        // no id before sending anything, so every deletion "failed" without
        // ever reaching Agentic.
        entry.setId(toLong(snapshot.get("id")));
        entry.setStartTime(toLocalDateTime(snapshot.get("startTime")));
        entry.setEndTime(toLocalDateTime(snapshot.get("endTime")));
        entry.setDescription(asText(snapshot.get("description"), "Untitled task"));
        entry.setDuration(toLong(snapshot.get("duration")) != null ? toLong(snapshot.get("duration")) : 0L);
        entry.setBillable(Boolean.TRUE.equals(snapshot.get("billable")) || "true".equalsIgnoreCase(asText(snapshot.get("billable"), "false")));
        entry.setPositionTop(asText(snapshot.get("positionTop"), null));
        entry.setPositionLeft(asText(snapshot.get("positionLeft"), null));

        List<Long> tagIds = new ArrayList<>();
        Object rawTagIds = snapshot.get("tagIds");
        if (rawTagIds instanceof List<?> list) {
            for (Object rawTagId : list) {
                Long tagId = toLong(rawTagId);
                if (tagId != null) {
                    tagIds.add(tagId);
                }
            }
        }
        entry.setTagIds(tagIds);

        Project project = new Project();
        project.setId(toLong(snapshot.get("projectId")));
        project.setName(asText(snapshot.get("projectName"), null));
        if (project.getId() != null || (project.getName() != null && !project.getName().isBlank())) {
            entry.setProject(project);
        }

        return entry;
    }

    private Map<String, Object> asMap(Object value) {
        if (!(value instanceof Map<?, ?> rawMap)) {
            return Map.of();
        }

        Map<String, Object> normalized = new LinkedHashMap<>();
        rawMap.forEach((key, mapValue) -> normalized.put(String.valueOf(key), mapValue));
        return normalized;
    }

    private String asText(Object value, String fallback) {
        if (value == null) {
            return fallback;
        }

        String text = String.valueOf(value).trim();
        return text.isEmpty() ? fallback : text;
    }

    private LocalDateTime toLocalDateTime(Object value) {
        String text = asText(value, null);
        if (text == null || text.isBlank()) {
            return null;
        }
        try {
            return LocalDateTime.parse(text);
        } catch (java.time.format.DateTimeParseException e) {
            return null;
        }
    }

    private Long toLong(Object value) {
        if (value instanceof Number number) {
            return number.longValue();
        }
        if (value instanceof String text) {
            try {
                return Long.parseLong(text.trim());
            } catch (NumberFormatException ignored) {
                return null;
            }
        }
        return null;
    }
}
