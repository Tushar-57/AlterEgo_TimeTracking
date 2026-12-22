package com.tushar.demo.timetracker.service;

import java.time.Instant;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.util.StringUtils;

/**
 * Keeps the last two emailed codes usable, in the one column that holds the hash.
 *
 * Email arrives late and out of order. Someone who asks for a second code and
 * then types the first one, because that is the email that showed up, used to be
 * told it was invalid. The two hashes are separated by a space, which a BCrypt
 * hash never contains.
 */
public final class OneTimeCodes {

    private static final String SEPARATOR = " ";

    private OneTimeCodes() {
    }

    /** The value to store once a new code is issued: the new hash, then the previous one if it still counts. */
    public static String withNewest(String newHash, String stored, Instant storedExpiresAt) {
        boolean previousStillValid = StringUtils.hasText(stored)
            && storedExpiresAt != null
            && Instant.now().isBefore(storedExpiresAt);
        return previousStillValid ? newHash + SEPARATOR + stored.split(SEPARATOR)[0] : newHash;
    }

    public static boolean matches(PasswordEncoder encoder, String secret, String stored) {
        if (!StringUtils.hasText(stored)) {
            return false;
        }
        for (String hash : stored.split(SEPARATOR)) {
            if (encoder.matches(secret, hash)) {
                return true;
            }
        }
        return false;
    }
}
