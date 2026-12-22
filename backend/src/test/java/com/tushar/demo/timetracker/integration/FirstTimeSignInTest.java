package com.tushar.demo.timetracker.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.tushar.demo.timetracker.service.MailerooEmailService;
import com.tushar.demo.timetracker.service.MailerooEmailService.DeliveryResult;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

/** What someone new can run into between "Create account" and being signed in. */
@SpringBootTest(properties = {
    "app.auth.signup.mx-check-enabled=false",
    "app.auth.email-verification.dev-return-code=true",
    "app.auth.password-reset.dev-return-code=true",
    "spring.datasource.url=jdbc:h2:mem:first-time-sign-in"
})
@AutoConfigureMockMvc
class FirstTimeSignInTest {

    private static final String PASSWORD = "A-long-enough-1-password";
    private static final AtomicInteger NEXT_IP = new AtomicInteger(1);

    @Autowired
    private MockMvc mvc;
    @Autowired
    private ObjectMapper json;
    @MockBean
    private MailerooEmailService mail;

    private String email;

    @BeforeEach
    void setUp() {
        email = "new-" + UUID.randomUUID() + "@example.test";
        DeliveryResult sent = DeliveryResult.sent("ok");
        when(mail.sendVerificationCode(anyString(), any(), anyString(), anyLong())).thenReturn(sent);
        when(mail.sendPasswordResetCode(anyString(), any(), anyString(), anyLong())).thenReturn(sent);
        when(mail.sendAccountExists(anyString(), any())).thenReturn(sent);
    }

    private record Reply(int status, JsonNode body) {
        String text(String field) {
            return body.path(field).asText();
        }
    }

    private Reply send(String path, Map<String, String> body) throws Exception {
        MvcResult result = mvc.perform(post("/api/auth/" + path)
                .contentType("application/json")
                // Each call from its own address, so the per-minute limit stays out of it.
                .header("X-Forwarded-For", "10.0.0." + NEXT_IP.getAndIncrement())
                .content(json.writeValueAsString(body)))
            .andReturn();
        return new Reply(result.getResponse().getStatus(), json.readTree(result.getResponse().getContentAsString()));
    }

    private Reply signUp(String name) throws Exception {
        return send("signup", Map.of("name", name, "email", email, "password", PASSWORD));
    }

    private Reply confirm(String code) throws Exception {
        return send("email-verification/confirm", Map.of("email", email, "code", code));
    }

    private void assertSignedIn(Reply reply) throws Exception {
        assertThat(reply.status()).isEqualTo(200);
        assertThat(reply.body().at("/user/email").asText()).isEqualTo(email);
        int me = mvc.perform(get("/api/auth/validate").header("Authorization", "Bearer " + reply.text("token")))
            .andReturn().getResponse().getStatus();
        assertThat(me).isEqualTo(200);
    }

    @Test
    void theCodeSignsThemIn() throws Exception {
        assertSignedIn(confirm(signUp("Maya").text("devCode")));
    }

    @Test
    void theFirstCodeStillWorksAfterAskingForAnother() throws Exception {
        String first = signUp("Maya").text("devCode");
        String second = send("email-verification/request", Map.of("email", email)).text("devCode");
        assertThat(second).isNotEmpty();
        assertSignedIn(confirm(first));
    }

    @Test
    void onlyTheLastTwoCodesWork() throws Exception {
        String first = signUp("Maya").text("devCode");
        String second = send("email-verification/request", Map.of("email", email)).text("devCode");
        String third = send("email-verification/request", Map.of("email", email)).text("devCode");
        if (!first.equals(second) && !first.equals(third)) {
            assertThat(confirm(first).status()).isEqualTo(400);
        }
        assertSignedIn(confirm(second));
    }

    @Test
    void aWrongCodeNeverSignsAnyoneIn() throws Exception {
        String code = signUp("Maya").text("devCode");
        String wrong = code.equals("000000") ? "000001" : "000000";
        for (int tries = 0; tries < 5; tries++) {
            Reply reply = confirm(wrong);
            assertThat(reply.status()).isEqualTo(400);
            assertThat(reply.body().has("token")).isFalse();
        }
        // Five wrong tries use the code up.
        assertThat(confirm(code).status()).isEqualTo(400);
    }

    @Test
    void aVerifiedAddressGetsNoTokenFromTheCodePage() throws Exception {
        confirm(signUp("Maya").text("devCode"));
        Reply again = confirm("123456");
        assertThat(again.body().has("token")).isFalse();
    }

    @Test
    void signingUpTwiceEmailsThatTheAccountExists() throws Exception {
        confirm(signUp("Maya").text("devCode"));
        Reply again = signUp("Maya");
        assertThat(again.status()).isEqualTo(202);
        assertThat(again.body().has("devCode")).isFalse();
        verify(mail).sendAccountExists(eq(email), any());
    }

    @Test
    void anUnverifiedAddressIsNotToldItExists() throws Exception {
        signUp("Maya");
        signUp("Maya");
        verify(mail, never()).sendAccountExists(anyString(), any());
    }

    @Test
    void resettingThePasswordAlsoProvesTheAddress() throws Exception {
        signUp("Maya");
        String code = send("password-reset/request", Map.of("email", email)).text("devCode");
        String changed = "Another-long-1-password";
        assertSignedIn(send("password-reset/confirm", Map.of("email", email, "code", code, "newPassword", changed)));
        assertSignedIn(send("login", Map.of("email", email, "password", changed)));
    }

    @Test
    void anEmailThatCouldNotBeSentIsSaid() throws Exception {
        when(mail.sendVerificationCode(anyString(), any(), anyString(), anyLong()))
            .thenReturn(DeliveryResult.failed("down"));
        assertThat(signUp("Maya").body().path("emailFailed").asBoolean()).isTrue();
    }

    @Test
    void namesInAnyScriptAreAccepted() throws Exception {
        assertThat(signUp("तुषार शर्मा").status()).isEqualTo(202);
        assertThat(signUp("Siobhán O’Brien").status()).isEqualTo(202);
        assertThat(signUp("<b>Maya</b>").status()).isEqualTo(400);
    }
}
