package com.github.benomite.brigade;

import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

public final class Empreinte {

    public static final class Refusee extends CertificateException {
        Refusee(String message) {
            super(message);
        }
    }

    private static final String PREFIXE = "sha256:";
    private static final char[] HEXA = "0123456789abcdef".toCharArray();

    private Empreinte() {}

    public static boolean valide(String empreinte) {
        return empreinte != null && empreinte.matches("sha256:[0-9a-f]{64}");
    }

    public static String de(byte[] der) throws GeneralSecurityException {
        byte[] condense = MessageDigest.getInstance("SHA-256").digest(der);
        StringBuilder texte = new StringBuilder(PREFIXE);
        for (byte octet : condense) texte.append(HEXA[(octet >> 4) & 0xf]).append(HEXA[octet & 0xf]);
        return texte.toString();
    }

    public static X509TrustManager qui(String attendue) {
        return new X509TrustManager() {
            @Override
            public void checkServerTrusted(X509Certificate[] chaine, String type) throws CertificateException {
                if (chaine == null || chaine.length == 0) throw new Refusee("the station presented no certificate");
                String presentee;
                try {
                    presentee = de(chaine[0].getEncoded());
                } catch (GeneralSecurityException erreur) {
                    throw new Refusee("the station's certificate cannot be read: " + erreur.getMessage());
                }
                if (!presentee.equals(attendue)) throw new Refusee("the station's certificate is " + presentee + ", not " + attendue);
            }

            @Override
            public void checkClientTrusted(X509Certificate[] chaine, String type) throws CertificateException {
                throw new CertificateException("this phone presents no certificate");
            }

            @Override
            public X509Certificate[] getAcceptedIssuers() {
                return new X509Certificate[0];
            }
        };
    }

    public static SSLContext contexte(X509TrustManager gardien) throws GeneralSecurityException {
        SSLContext contexte = SSLContext.getInstance("TLS");
        contexte.init(null, new TrustManager[] {gardien}, new SecureRandom());
        return contexte;
    }
}
