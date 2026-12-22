package com.tushar.demo.timetracker.model;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

class SavedFaceTest {

    @Test
    void aFaceSavedByTheOldSetupPointsAtThePictureTheSiteServes() {
        OnboardingEntity profile = new OnboardingEntity();
        profile.setCoachAvatar("src/public/avatars/av4.svg");

        assertEquals("/avatars/av4.svg", profile.getCoachAvatar());
        assertEquals("/avatars/av4.svg", new MentorEntity("Sage", "Patient", "Alex", "src/public/avatars/av4.svg").getAvatar());
    }

    @Test
    void otherFacesAreLeftAlone() {
        assertEquals("/avatars/av4.svg", new MentorEntity("Sage", "Patient", "Alex", "/avatars/av4.svg").getAvatar());
        assertNull(new OnboardingEntity().getCoachAvatar());
    }
}
