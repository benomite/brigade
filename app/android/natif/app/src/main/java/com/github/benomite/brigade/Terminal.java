package com.github.benomite.brigade;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import javax.net.ssl.SSLContext;
import javax.net.ssl.X509TrustManager;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONException;

@CapacitorPlugin(name = "Terminal")
public class Terminal extends Plugin {

    static final int DELAI_PAR_ADRESSE_MS = 3000;
    static final int PING_S = 30;
    static final String CHEMIN = "second";

    static final String AUCUNE_ADRESSE = "no-address";
    static final String EMPREINTE = "fingerprint";
    static final String IDENTIFIANT_REFUSE = "credential";
    static final String PROJET_NON_SERVI = "not-served";

    private final AtomicInteger suivante = new AtomicInteger();
    private final Map<Integer, WebSocket> ouvertes = new ConcurrentHashMap<>();

    @PluginMethod
    public void ouvrir(PluginCall call) {
        String projet = call.getString("project");
        String empreinte = call.getString("fingerprint");
        Integer port = call.getInt("port");
        List<String> adresses = adressesDe(call.getArray("addresses"));
        if (projet == null || !projet.matches("[A-Za-z0-9._-]+") || projet.equals(".") || projet.equals("..")) {
            call.reject("a terminal needs the project's name");
            return;
        }
        if (!Empreinte.valide(empreinte)) {
            call.reject("a terminal needs the station's fingerprint, as sha256:<64 hex digits>");
            return;
        }
        if (port == null || port < 1 || port > 65535 || adresses.isEmpty()) {
            call.reject("a terminal needs the station's addresses and port");
            return;
        }
        int id = suivante.incrementAndGet();
        JSObject rendu = new JSObject();
        rendu.put("id", id);
        call.resolve(rendu);
        String jeton = Coffre.jeton(getContext());
        if (jeton == null) {
            echec(id, IDENTIFIANT_REFUSE);
            return;
        }
        essayer(id, adresses, 0, port, projet, empreinte, jeton);
    }

    private static List<String> adressesDe(JSArray tableau) {
        List<String> adresses = new ArrayList<>();
        if (tableau == null) return adresses;
        try {
            for (Object adresse : tableau.toList()) if (adresse instanceof String && !((String) adresse).isEmpty()) adresses.add((String) adresse);
        } catch (JSONException erreur) {
            return new ArrayList<>();
        }
        return adresses;
    }

    private void essayer(int id, List<String> adresses, int rang, int port, String projet, String empreinte, String jeton) {
        if (rang >= adresses.size()) {
            echec(id, AUCUNE_ADRESSE);
            return;
        }
        String adresse = adresses.get(rang);
        HttpUrl url;
        SSLContext contexte;
        X509TrustManager gardien = Empreinte.qui(empreinte);
        try {
            url = new HttpUrl.Builder().scheme("https").host(adresse).port(port).addPathSegment(CHEMIN).addPathSegment(projet).build();
            contexte = Empreinte.contexte(gardien);
        } catch (IllegalArgumentException | java.security.GeneralSecurityException erreur) {
            essayer(id, adresses, rang + 1, port, projet, empreinte, jeton);
            return;
        }
        OkHttpClient client = new OkHttpClient.Builder()
            .sslSocketFactory(contexte.getSocketFactory(), gardien)
            .hostnameVerifier((nom, session) -> true)
            .connectTimeout(DELAI_PAR_ADRESSE_MS, TimeUnit.MILLISECONDS)
            .readTimeout(DELAI_PAR_ADRESSE_MS, TimeUnit.MILLISECONDS)
            .pingInterval(PING_S, TimeUnit.SECONDS)
            .build();
        Request demande = new Request.Builder().url(url).header("Authorization", "Bearer " + jeton).build();
        client.newWebSocket(demande, new WebSocketListener() {
            private boolean ouverte;

            @Override
            public void onOpen(WebSocket socket, Response reponse) {
                ouverte = true;
                ouvertes.put(id, socket);
                JSObject donnees = new JSObject();
                donnees.put("id", id);
                donnees.put("address", adresse);
                notifyListeners("ouverte", donnees);
            }

            @Override
            public void onMessage(WebSocket socket, String texte) {
                JSObject donnees = new JSObject();
                donnees.put("id", id);
                donnees.put("data", texte);
                notifyListeners("trame", donnees);
            }

            @Override
            public void onClosed(WebSocket socket, int code, String raison) {
                ouvertes.remove(id);
                fermee(id, code, raison);
            }

            @Override
            public void onFailure(WebSocket socket, Throwable erreur, Response reponse) {
                ouvertes.remove(id);
                if (ouverte) {
                    fermee(id, 1006, String.valueOf(erreur.getMessage()));
                    return;
                }
                int statut = reponse == null ? 0 : reponse.code();
                if (statut == 401) echec(id, IDENTIFIANT_REFUSE);
                else if (statut == 404) echec(id, PROJET_NON_SERVI);
                else if (refuseeParLEmpreinte(erreur)) echec(id, EMPREINTE);
                else essayer(id, adresses, rang + 1, port, projet, empreinte, jeton);
            }
        });
    }

    private static boolean refuseeParLEmpreinte(Throwable erreur) {
        for (Throwable cause = erreur; cause != null; cause = cause.getCause()) if (cause instanceof Empreinte.Refusee) return true;
        return false;
    }

    private void echec(int id, String cause) {
        JSObject donnees = new JSObject();
        donnees.put("id", id);
        donnees.put("cause", cause);
        notifyListeners("echec", donnees);
    }

    private void fermee(int id, int code, String raison) {
        JSObject donnees = new JSObject();
        donnees.put("id", id);
        donnees.put("code", code);
        donnees.put("reason", raison);
        notifyListeners("fermeture", donnees);
    }

    @PluginMethod
    public void envoyer(PluginCall call) {
        Integer id = call.getInt("id");
        String texte = call.getString("texte");
        WebSocket socket = id == null ? null : ouvertes.get(id);
        if (texte == null) {
            call.reject("a frame to send is text");
            return;
        }
        if (socket == null || !socket.send(texte)) {
            call.reject("this terminal is not open");
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void fermer(PluginCall call) {
        Integer id = call.getInt("id");
        WebSocket socket = id == null ? null : ouvertes.remove(id);
        if (socket != null) {
            socket.close(1000, null);
            fermee(id, 1000, "");
        }
        call.resolve();
    }
}
