import { Stack } from "expo-router";
import { useContext, useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { AuthProvider } from "../providers/AuthProvider";
import { PhotoUploadProvider } from "../providers/PhotoUploadProvider";
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_700Bold,
} from "@expo-google-fonts/inter";
import { Text, View, Platform, AppState } from "react-native";
import {
  Provider as PaperProvider,
  ActivityIndicator,
} from "react-native-paper";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { enableScreens } from "react-native-screens";
import Toast from "react-native-toast-message";
import { toastConfig } from "../toastConfig";
import * as Notifications from "expo-notifications";

import { AuthContext } from "../providers/AuthProvider";
import { useRouter, useSegments, usePathname } from "expo-router";
import { canUseNativeScheduler, canUseOperations } from '../utils/moduleAccess';

enableScreens();

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true, // shows alert while app is foregrounded
    shouldShowList: true, // puts it in the notification center
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

export function AuthGate() {
  const { authIsBootstrapping, currentUser, refreshCurrentUser } = useContext(AuthContext);

  useEffect(() => {
    if (!currentUser?.isProjectManager) return;
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshCurrentUser().catch(() => {});
    });
    return () => listener.remove();
  }, [currentUser?.id, currentUser?.isProjectManager, refreshCurrentUser]);

  if (authIsBootstrapping) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }

  // Protected routes also remove restricted screens from the back stack. This
  // prevents deep links or Android Back from reopening operations in only-mode.
  return <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="index" />
    <Stack.Protected guard={!currentUser}>
      <Stack.Screen name="login" /><Stack.Screen name="signup" /><Stack.Screen name="forgot-password" />
    </Stack.Protected>
    <Stack.Protected guard={!!currentUser}>
      <Stack.Screen name="(tabs)" /><Stack.Screen name="user-profile" />
      <Stack.Screen name="change-password" /><Stack.Screen name="security" /><Stack.Screen name="module-access" />
    </Stack.Protected>
    <Stack.Protected guard={canUseNativeScheduler(currentUser)}><Stack.Screen name="scheduler" /></Stack.Protected>
    <Stack.Protected guard={canUseOperations(currentUser)}>
      <Stack.Screen name="my-airports" /><Stack.Screen name="my-documents" /><Stack.Screen name="job-success" />
      <Stack.Screen name="job-details/[jobId]/index" /><Stack.Screen name="job-details/[jobId]/comments" />
    </Stack.Protected>
  </Stack>;
}

export default function Layout() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_700Bold,
  });

  // Set Inter as the default font globally for all <Text />
  if (fontsLoaded) {
    Text.defaultProps = Text.defaultProps || {};
    Text.defaultProps.style = { fontFamily: "Inter_400Regular" };
  }

  if (!fontsLoaded) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <Text>Loading fonts...</Text>
      </View>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <PaperProvider>
          <AuthProvider>
            <PhotoUploadProvider><AuthGate /></PhotoUploadProvider>
            <StatusBar style="auto" />
            {/* <Toast
                config={toastConfig}
                position="top"
                autoHide={true}
                visibilityTime={2500}
                topOffset={12}
                onShow={() => console.log("[toast] show")}
                onHide={() => console.log("[toast] hide")}
                /> */}
          </AuthProvider>
        </PaperProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
