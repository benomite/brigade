import com.github.benomite.brigade.Empreinte;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

public final class EssaiEmpreinte {
    public static void main(String[] arguments) throws Exception {
        HttpsURLConnection connexion = (HttpsURLConnection) new URL(arguments[0]).openConnection();
        connexion.setSSLSocketFactory(Empreinte.contexte(Empreinte.qui(arguments[1])).getSocketFactory());
        connexion.setHostnameVerifier((nom, session) -> true);
        try {
            System.out.println("connected " + connexion.getResponseCode());
        } catch (javax.net.ssl.SSLException erreur) {
            for (Throwable cause = erreur; cause != null; cause = cause.getCause()) {
                if (cause instanceof Empreinte.Refusee) {
                    System.out.println("refused " + cause.getMessage());
                    return;
                }
            }
            throw erreur;
        }
    }
}
