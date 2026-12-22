package com.tushar.demo.timetracker.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.tushar.demo.timetracker.service.MailerooEmailService.DeliveryResult;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;

/** Talks to a small mail server on this machine, so nothing leaves it. */
class GmailSenderTest {

    @Test
    void sendsTheCodeFromTheGmailAccount() throws Exception {
        try (FakeMailServer server = new FakeMailServer(true)) {
            DeliveryResult result = service(server.port()).sendVerificationCode("new@example.test", "तुषार", "123456", 20);

            assertThat(result.sent()).isTrue();
            assertThat(server.lines).contains("RCPT TO:<new@example.test>", "Subject: 123456 is your Alter Ego code");
            assertThat(server.lines).anyMatch(line -> line.startsWith("MAIL FROM:<sender@example.test>"));
            assertThat(server.lines).contains("From: Alter Ego <sender@example.test>");
            assertThat(server.password).isEqualTo("abcdefghijklmnop");
        }
    }

    @Test
    void saysSoWhenGmailRefusesThePassword() throws Exception {
        try (FakeMailServer server = new FakeMailServer(false)) {
            DeliveryResult result = service(server.port()).sendVerificationCode("new@example.test", "Ravi", "123456", 20);

            assertThat(result.sent()).isFalse();
            assertThat(result.message()).startsWith("Gmail delivery failed").doesNotContain("abcdefghijklmnop");
        }
    }

    @Test
    void staysOffUntilBothSettingsAreThere() {
        assertThat(new GmailSender("", "", "localhost", 25, true).isConfigured()).isFalse();
        assertThat(new GmailSender("sender@example.test", " ", "localhost", 25, true).isConfigured()).isFalse();
    }

    private static MailerooEmailService service(int port) {
        GmailSender gmail = new GmailSender("sender@example.test", "abcd efgh ijkl mnop", "127.0.0.1", port, false);
        return new MailerooEmailService(new ObjectMapper(), gmail, true, "http://127.0.0.1:1", "", "", "Alter Ego", false, 1000);
    }

    private static final class FakeMailServer implements AutoCloseable {
        final List<String> lines = new CopyOnWriteArrayList<>();
        volatile String password;
        private final ServerSocket socket;
        private final boolean acceptPassword;

        FakeMailServer(boolean acceptPassword) throws IOException {
            this.acceptPassword = acceptPassword;
            this.socket = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"));
            Thread thread = new Thread(this::serve);
            thread.setDaemon(true);
            thread.start();
        }

        int port() {
            return socket.getLocalPort();
        }

        private void serve() {
            try (Socket client = socket.accept();
                 BufferedReader in = new BufferedReader(new InputStreamReader(client.getInputStream(), StandardCharsets.UTF_8));
                 PrintWriter out = new PrintWriter(client.getOutputStream(), false, StandardCharsets.UTF_8)) {
                reply(out, "220 ready");
                boolean inMessage = false;
                for (String line = in.readLine(); line != null; line = in.readLine()) {
                    lines.add(line);
                    if (inMessage) {
                        if (line.equals(".")) {
                            inMessage = false;
                            reply(out, "250 queued");
                        }
                    } else if (line.startsWith("EHLO")) {
                        reply(out, "250-localhost", "250 AUTH PLAIN");
                    } else if (line.startsWith("AUTH PLAIN")) {
                        String encoded = line.substring("AUTH PLAIN".length()).trim();
                        if (encoded.isEmpty()) {
                            reply(out, "334 ");
                            encoded = in.readLine();
                        }
                        String[] parts = new String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8).split("\0");
                        password = parts[parts.length - 1];
                        reply(out, acceptPassword ? "235 ok" : "535 5.7.8 Username and Password not accepted");
                    } else if (line.equals("DATA")) {
                        inMessage = true;
                        reply(out, "354 go on");
                    } else if (line.equals("QUIT")) {
                        reply(out, "221 bye");
                        return;
                    } else {
                        reply(out, "250 ok");
                    }
                }
            } catch (IOException ignored) {
                // The test is over.
            }
        }

        private static void reply(PrintWriter out, String... replies) {
            for (String reply : replies) {
                out.print(reply + "\r\n");
            }
            out.flush();
        }

        @Override
        public void close() throws IOException {
            socket.close();
        }
    }
}
