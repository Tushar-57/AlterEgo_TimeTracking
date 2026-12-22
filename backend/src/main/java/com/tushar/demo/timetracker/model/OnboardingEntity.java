package com.tushar.demo.timetracker.model;

import com.tushar.demo.timetracker.dto.request.OnboardingRequestDTO;
import com.tushar.demo.timetracker.dto.response.OnboardingResponseDTO;
import jakarta.persistence.*;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;
import com.fasterxml.jackson.databind.ObjectMapper;

@Entity
@Table(name = "onboarding")
public class OnboardingEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne
    @JoinColumn(name = "user_id", nullable = false)
    private Users user;

    @Column(nullable = false)
    private String role;

    @Embedded
    private MentorEntity mentor;

    @Column(name = "preferred_tone")
    private String preferredTone;

    @Column(name = "coach_avatar")
    private String coachAvatar;

    @Column(name = "coach_preferences", columnDefinition = "TEXT")
    private String coachPreferences;

    @Column(name = "domain_preferences", columnDefinition = "TEXT")
    private String domainPreferences;

    @OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)
    @JoinColumn(name = "onboarding_id")
    private List<GoalEntity> goals;

    @Embedded
    private AvailabilityEntity schedule;

    @Embedded
    private PlannerEntity planner;

    @Column(name = "priorities", columnDefinition = "TEXT") // Added priorities
    private String priorities;

    // Mapping methods
    public static OnboardingEntity fromRequestDTO(OnboardingRequestDTO dto, Users user) {
        OnboardingEntity entity = new OnboardingEntity();
        entity.setUser(user);
        entity.setRole(dto.getRole());
        entity.setMentor(new MentorEntity(
                dto.getMentor().getArchetype(),
                dto.getMentor().getStyle(),
                dto.getMentor().getName(),
                dto.getMentor().getAvatar()
        ));
        entity.setPreferredTone(dto.getPreferredTone());
        entity.setCoachAvatar(dto.getCoachAvatar());
        entity.setCoachPreferences(serializeJson(dto.getCoachPreferences()));
        entity.setDomainPreferences(serializeJson(dto.getDomainPreferences()));
        entity.setSchedule(new AvailabilityEntity(
                dto.getSchedule().getWorkHours().getStart(),
                dto.getSchedule().getWorkHours().getEnd(),
                dto.getSchedule().getDndHours().getStart(),
                dto.getSchedule().getDndHours().getEnd(),
                dto.getSchedule().getCheckIn().getPreferredTime(),
                dto.getSchedule().getCheckIn().getFrequency(),
                dto.getSchedule().getTimezone()
        ));

        List<GoalEntity> goalEntities = (dto.getGoals() == null ? List.<OnboardingRequestDTO.Goal>of() : dto.getGoals())
                .stream().map(goal -> new GoalEntity(
                goal.getId(),
                goal.getTitle(),
                goal.getDescription(),
                goal.getCategory(),
                goal.getPriority(),
                goal.getMilestones(),
                goal.getEndDate(),
                goal.getEstimatedEffortHours(),
                goal.getWhyItMatters(),
                toSmartCriteriaEntity(goal.getSmartCriteria())
        )).collect(Collectors.toList());
        entity.setGoals(goalEntities);

        PlannerEntity plannerEntity = new PlannerEntity();
        plannerEntity.setGoals(goalEntities);
        plannerEntity.setAvailability(new PlannerAvailabilityEntity(
                dto.getSchedule().getWorkHours().getStart(),
                dto.getSchedule().getWorkHours().getEnd(),
                dto.getSchedule().getDndHours().getStart(),
                dto.getSchedule().getDndHours().getEnd(),
                dto.getSchedule().getCheckIn().getPreferredTime(),
                dto.getSchedule().getCheckIn().getFrequency(),
                dto.getSchedule().getTimezone()
        ));
        plannerEntity.setRemindersEnabled(dto.getPlanner().getNotifications().isRemindersEnabled());
        plannerEntity.setCalendarSync(dto.getPlanner().getIntegrations() != null && dto.getPlanner().getIntegrations().isCalendarSync());
        plannerEntity.setTaskManagementSync(dto.getPlanner().getIntegrations() != null && dto.getPlanner().getIntegrations().isTaskManagementSync());
        entity.setPlanner(plannerEntity);

        // Serialize answers to JSON
        entity.setPriorities(serializeJson(dto.getAnswers()));

        return entity;
    }

    private static String serializeJson(Object value) {
        if (value == null) {
            return null;
        }

        ObjectMapper mapper = new ObjectMapper();
        try {
            return mapper.writeValueAsString(value);
        } catch (Exception e) {
            throw new RuntimeException("Failed to serialize onboarding payload", e);
        }
    }

    private Map<String, Object> parseJsonAsMap(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            return new LinkedHashMap<>();
        }

        ObjectMapper mapper = new ObjectMapper();
        try {
            return mapper.readValue(rawJson, Map.class);
        } catch (Exception ignored) {
            return new LinkedHashMap<>();
        }
    }

    public Map<String, Object> getCoachPreferencesAsMap() {
        return parseJsonAsMap(coachPreferences);
    }

    public Map<String, Object> getDomainPreferencesAsMap() {
        return parseJsonAsMap(domainPreferences);
    }

    public OnboardingResponseDTO toResponseDTO() {
        return new OnboardingResponseDTO(id, "Onboarding data saved successfully");
    }

    // Getters and setters
    public Long getId() { return id; }
    public void setId(Long id) { this.id = id; }
    public Users getUser() { return user; }
    public void setUser(Users user) { this.user = user; }
    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }
    public MentorEntity getMentor() { return mentor; }
    public void setMentor(MentorEntity mentor) { this.mentor = mentor; }
    public String getPreferredTone() { return preferredTone; }
    public void setPreferredTone(String preferredTone) { this.preferredTone = preferredTone; }
    public String getCoachAvatar() { return MentorEntity.servedPath(coachAvatar); }
    public void setCoachAvatar(String coachAvatar) { this.coachAvatar = coachAvatar; }
    public String getCoachPreferences() { return coachPreferences; }
    public void setCoachPreferences(String coachPreferences) { this.coachPreferences = coachPreferences; }
    public String getDomainPreferences() { return domainPreferences; }
    public void setDomainPreferences(String domainPreferences) { this.domainPreferences = domainPreferences; }
    public AvailabilityEntity getSchedule() { return schedule; }
    public void setSchedule(AvailabilityEntity schedule) { this.schedule = schedule; }
    public List<GoalEntity> getGoals() { return goals; }
    public void setGoals(List<GoalEntity> goals) { this.goals = goals; }
    public PlannerEntity getPlanner() { return planner; }
    public void setPlanner(PlannerEntity planner) { this.planner = planner; }
    public String getPriorities() { return priorities; }
    public void setPriorities(String priorities) { this.priorities = priorities; }

    public String getName() {
        if (mentor != null && mentor.getName() != null && !mentor.getName().isBlank()) {
            return mentor.getName();
        }
        if (user != null && user.getName() != null && !user.getName().isBlank()) {
            return user.getName();
        }
        return "Your Alter Ego";
    }

    /**
     * SMART criteria are optional on a goal. A goal sent without them, or with
     * only some of them, used to fail the whole onboarding save with a
     * NullPointerException.
     */
    private static SmartCriteriaEntity toSmartCriteriaEntity(OnboardingRequestDTO.SmartCriteria criteria) {
        if (criteria == null) {
            return new SmartCriteriaEntity(false, null, false, null, false, null, false, null, false, null);
        }
        return new SmartCriteriaEntity(
                isChecked(criteria.getSpecific()), noteOf(criteria.getSpecific()),
                isChecked(criteria.getMeasurable()), noteOf(criteria.getMeasurable()),
                isChecked(criteria.getAchievable()), noteOf(criteria.getAchievable()),
                isChecked(criteria.getRelevant()), noteOf(criteria.getRelevant()),
                isChecked(criteria.getTimeBound()), noteOf(criteria.getTimeBound())
        );
    }

    private static boolean isChecked(OnboardingRequestDTO.SmartCriteriaField field) {
        return field != null && field.isChecked();
    }

    private static String noteOf(OnboardingRequestDTO.SmartCriteriaField field) {
        return field == null ? null : field.getNote();
    }
}