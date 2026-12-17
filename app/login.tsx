import { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  Alert,
  StyleSheet,
  ScrollView,
  Linking,
} from "react-native";
import LottieView from "lottie-react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useAuth } from "../hooks/useAuth";
import { TextInput } from "react-native-paper";
import type { ReactivationNotice } from "../services/loginService";
import { signedInLanding } from '../utils/moduleAccess';
import MfaVerification from '../components/MfaVerification';
import { MfaLoginError, type MfaChallenge, type VerifiedLogin } from '../services/loginService';

export default function LoginScreen() {
  const router = useRouter();
  const { login, completeLogin } = useAuth();
  const insets = useSafeAreaInsets();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [secure, setSecure] = useState(true);
  const [loading, setLoading] = useState(false);
  const [reactivation, setReactivation] = useState<ReactivationNotice | null>(null);
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallenge | null>(null);
  const finishMfa = async (data: VerifiedLogin) => {
    setLoading(true);
    try {
      const user = await completeLogin(data);
      if (!user) throw new Error('Unable to load your account.');
      router.replace(signedInLanding(user));
    } catch { setMfaChallenge(null); Alert.alert('Sign in again', 'Your verification completed, but we could not load your account. Please sign in again.'); }
    finally { setLoading(false); }
  };

  const handleLogin = async () => {
    setLoading(true);
    try {
      const result = await login(email, password);
      if (result.kind === 'mfa') {
        setPassword(''); setMfaChallenge(result.challenge);
      } else if (result.kind === "reactivation") {
        setPassword("");
        setReactivation(result.notice);
      } else if (result.user) {
        router.replace(signedInLanding(result.user));
      } else {
        throw new Error("Could not fetch user");
      }
    } catch (err) {
      Alert.alert("Login Failed", err instanceof MfaLoginError ? err.message : "Invalid email or password");
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <LottieView
          source={require("../assets/animations/progress-bar.json")}
          autoPlay
          loop
          style={{ width: 150, height: 150 }}
        />
      </View>
    );
  }

  if (mfaChallenge) return <SafeAreaView style={styles.container}><ScrollView automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingVertical: 32, paddingBottom: insets.bottom + 32 }]}><MfaVerification challenge={mfaChallenge} onComplete={finishMfa} onCancel={() => setMfaChallenge(null)} /></ScrollView></SafeAreaView>;

  if (reactivation) {
    return (
      <SafeAreaView style={styles.container}>
        <ScrollView contentContainerStyle={[styles.content, { paddingVertical: 32, paddingBottom: insets.bottom + 32 }]}>
          <Image source={require("../assets/logo_2618936_web.png")} style={styles.logo} resizeMode="contain" />
          <View style={styles.form}>
            <Text accessibilityRole="header" style={styles.noticeTitle}>{reactivation.title}</Text>
            <Text accessibilityLiveRegion="polite" selectable style={styles.noticeMessage}>{reactivation.message}</Text>
            {reactivation.delivery === "sent" && (
              <Text style={styles.noticeMessage}>
                After creating your new password on the website, return to this app and sign in with it.
              </Text>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.button}
              onPress={() => { setReactivation(null); setSecure(true); }}
            >
              <Text style={styles.buttonText}>Back to sign in</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        keyboardShouldPersistTaps="always"
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 100 },
        ]}
      >
        <Image
          source={require("../assets/logo_2618936_web.png")}
          style={styles.logo}
          resizeMode="contain"
        />

        <View style={styles.form}>
          <TextInput
            label="Username"
            value={email}
            onChangeText={setEmail}
            mode="outlined"
            activeOutlineColor="#3B82F6" // Tailwind blue-500
            outlineColor="#D1D5DB" // Tailwind gray-300
            autoCapitalize="none"
            style={{ marginVertical: 5, backgroundColor: "white" }}
          />
          <TextInput
            label="Password"
            value={password}
            onChangeText={setPassword}
            autoCapitalize="none"
            secureTextEntry={secure}
            mode="outlined"
            activeOutlineColor="#3B82F6" // Tailwind blue-500
            outlineColor="#D1D5DB" // Tailwind gray-300
            style={{ marginVertical: 5, backgroundColor: "white" }}
            right={
              <TextInput.Icon
                icon={secure ? "eye-off" : "eye"}
                onPress={() => setSecure(!secure)}
              />
            }
          />

          <TouchableOpacity
            onPress={() => router.push("/forgot-password")}
            style={{ alignSelf: "flex-end", paddingVertical: 15 }}
          >
            <Text style={{ color: "#2563EB", fontSize: 16 }}>
              Forgot password?
            </Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.button} onPress={handleLogin}>
            <Text style={styles.buttonText}>Login</Text>
          </TouchableOpacity>
        </View>
        <View style={{ marginTop: 24, alignItems: "center" }}>
          <Text style={{ fontSize: 16, color: "#6B7280" }}>
            Don't have an account?
            <Text
              style={{ color: "#2563EB", marginLeft: 4 }}
              onPress={() => router.replace("/signup")}
            >
              {" "}
              Sign up
            </Text>
          </Text>
        </View>
      </ScrollView>

      {/* Footer Terms and Privacy */}
      <View style={[styles.footer, { paddingBottom: insets.bottom }]}>
        <Text style={styles.footerText}>By logging in, you agree to our</Text>
        <Text
          style={[styles.footerText, styles.link]}
          onPress={() =>
            Linking.openURL("https://www.livetakeoff.com/privacy-policy")
          }
        >
          Terms and Conditions and Privacy Policy
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  noticeTitle: {
    fontSize: 24,
    fontWeight: "700",
    color: "#111827",
    marginBottom: 16,
  },
  noticeMessage: {
    fontSize: 16,
    lineHeight: 24,
    color: "#4B5563",
    marginBottom: 24,
  },
  container: {
    flex: 1,
    backgroundColor: "#ffffff",
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 10,
  },
  logo: {
    width: 128,
    height: 128,
    marginBottom: 24,
    justifyContent: "center",
    alignSelf: "center",
  },
  title: {
    fontSize: 28,
    fontWeight: "800",
    color: "#1d4ed8", // Tailwind's blue-700
    marginBottom: 24,
  },
  form: {
    width: "90%",
    maxWidth: 400,
    alignSelf: "center",
  },
  input: {
    borderWidth: 1,
    borderColor: "#d1d5db", // Tailwind's gray-300
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 16,
    backgroundColor: "#f9fafb", // Tailwind's gray-50
    fontSize: 16,
  },
  button: {
    backgroundColor: "#ef4444", // Tailwind's red-500
    paddingVertical: 12,
    borderRadius: 12,
    shadowColor: "#000",
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
    elevation: 3, // Android shadow
  },
  buttonText: {
    color: "#ffffff",
    textAlign: "center",
    fontSize: 18,
    fontWeight: "600",
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: "#E5E7EB", // light gray border
    alignItems: "center",
  },
  footerText: {
    fontSize: 12,
    color: "#6B7280", // Tailwind's gray-500
    textAlign: "center",
  },
  link: {
    color: "#2563EB", // Tailwind's blue-500
    textDecorationLine: "underline",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#fff", // or 'rgba(255,255,255,0.9)' for overlay effect
  },
});
