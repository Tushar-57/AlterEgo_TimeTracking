package com.tushar.demo.timetracker.integration;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;

import com.tushar.demo.timetracker.model.TimeEntry;
import com.tushar.demo.timetracker.repository.AgenticSyncOutboxRepository;
import com.tushar.demo.timetracker.repository.TimeEntryDetailRepository;
import com.tushar.demo.timetracker.repository.TimeEntryRepository;
import com.tushar.demo.timetracker.repository.UserRepository;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * A deleted entry is rebuilt from the snapshot taken when it was queued. The
 * rebuilt entry used to have no id, so its deletion was never sent.
 */
class AgenticSyncOutboxDeletionSnapshotTest {

    private final AgenticSyncOutboxService service = new AgenticSyncOutboxService(
            mock(AgenticSyncOutboxRepository.class),
            mock(AgenticKnowledgeSyncService.class),
            mock(UserRepository.class),
            mock(TimeEntryRepository.class),
            mock(TimeEntryDetailRepository.class),
            false, 25, 8, 30, 900);

    @Test
    void theRebuiltEntryKeepsItsIdAndTimes() {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("id", 190);
        snapshot.put("description", "Self: Woke Up");
        snapshot.put("startTime", "2026-12-21T06:00:00");
        snapshot.put("endTime", "2026-12-21T06:05:00");
        snapshot.put("duration", 300);
        snapshot.put("tagIds", List.of(3, 7));

        TimeEntry entry = service.deserializeTimeEntrySnapshot(snapshot);

        assertEquals(190L, entry.getId());
        assertEquals(LocalDateTime.of(2026, 12, 21, 6, 0), entry.getStartTime());
        assertEquals(LocalDateTime.of(2026, 12, 21, 6, 5), entry.getEndTime());
        assertEquals(List.of(3L, 7L), entry.getTagIds());
    }

    @Test
    void anUnreadableTimeIsLeftEmptyRatherThanFailingTheDeletion() {
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("id", "191");
        snapshot.put("startTime", "not a time");

        TimeEntry entry = service.deserializeTimeEntrySnapshot(snapshot);

        assertEquals(191L, entry.getId());
        assertNull(entry.getStartTime());
    }
}
