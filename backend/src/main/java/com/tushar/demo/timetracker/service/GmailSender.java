package com.tushar.demo.timetracker.service;

import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import java.io.UnsupportedEncodingException;
import java.nio.charset.StandardCharsets;
import java.util.Properties;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

/** Sends through a Gmail account, signed in with an app password. */
@Component
public class GmailSender {

    private static final String TIMEOUT_MS = "8000";

    private final String address;
    private final JavaMailSenderImpl sender;

    public GmailSender(
        @Value("${app.mail.gmail.address:}") String address,
        @Value("${app.mail.gmail.app-password:}") String appPassword,
        @Value("${app.mail.gmail.host:smtp.gmail.com}") String host,
        @Value("${app.mail.gmail.port:587}") int port,
        @Value("${app.mail.gmail.require-tls:true}") boolean requireTls
    ) {
        this.address = address.trim();
        // Google shows the password in four groups; the spaces are not part of it.
        String password = appPassword.replaceAll("\\s", "");
        if (!StringUtils.hasText(this.address) || password.isEmpty()) {
            this.sender = null;
            return;
        }

        this.sender = new JavaMailSenderImpl();
        sender.setHost(host);
        sender.setPort(port);
        sender.setUsername(this.address);
        sender.setPassword(password);
        sender.setDefaultEncoding(StandardCharsets.UTF_8.name());

        Properties mail = sender.getJavaMailProperties();
        mail.put("mail.smtp.auth", "true");
        mail.put("mail.smtp.starttls.enable", String.valueOf(requireTls));
        mail.put("mail.smtp.starttls.required", String.valueOf(requireTls));
        mail.put("mail.smtp.ssl.checkserveridentity", "true");
        // The person signing up is waiting for this.
        mail.put("mail.smtp.connectiontimeout", TIMEOUT_MS);
        mail.put("mail.smtp.timeout", TIMEOUT_MS);
        mail.put("mail.smtp.writetimeout", TIMEOUT_MS);
    }

    public boolean isConfigured() {
        return sender != null;
    }

    public void send(String to, String fromName, String subject, String plain, String html)
        throws MessagingException, UnsupportedEncodingException {
        MimeMessage message = sender.createMimeMessage();
        MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
        helper.setFrom(address, fromName);
        helper.setTo(to);
        helper.setSubject(subject);
        helper.setText(plain, html);
        sender.send(message);
    }
}
