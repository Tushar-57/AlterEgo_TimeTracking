package com.tushar.demo.timetracker.service;

import com.tushar.demo.timetracker.dto.request.StartTimeEntryRequest;
import com.tushar.demo.timetracker.dto.request.addTimeEntryRequest;
import com.tushar.demo.timetracker.model.TimeEntry;
import com.tushar.demo.timetracker.model.Users;

import java.time.LocalDateTime;
import java.util.List;

public interface TimeEntryService {
    TimeEntry startTimeEntry(StartTimeEntryRequest request, Users user);
    TimeEntry addTimeEntry(addTimeEntryRequest request, Users user);
    TimeEntry updateTimeEntry(Long timerId, addTimeEntryRequest request, Users user);
    void deleteTimeEntry(Long timerId, Users user);
    TimeEntry continueTimeEntry(Long timerId, Users user);
    TimeEntry stopTimer(Long timerId, Users user, LocalDateTime manualEnd);
    TimeEntry updateActiveTimer(StartTimeEntryRequest request, Users user);
    TimeEntry getActiveTimer(Users user);
    List<TimeEntry> getRecentTimeEntries(Users user, int limit);
    List<TimeEntry> getTimeEntriesBetweenDates(Users user, LocalDateTime start, LocalDateTime end);
    TimeEntry updateTimerPosition(Long timerId, Users user, String positionTop, String positionLeft);
}