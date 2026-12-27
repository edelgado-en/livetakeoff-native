import { Tabs } from "expo-router";
import { useContext } from "react";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { Platform, Text, useWindowDimensions } from "react-native";

import { AuthContext } from "../../providers/AuthProvider";
import { canUseOperations, canUseNativeScheduler } from "../../utils/moduleAccess";

export default function TabsLayout() {
  const { currentUser } = useContext(AuthContext);
  const { fontScale } = useWindowDimensions();
  const android = Platform.OS === "android";

  const tabLabel = (label: string) => android
    ? ({ color }: { color: string }) => (
        <Text allowFontScaling={false} style={{ color, fontSize: 12 * fontScale, textAlign: "center" }}>{label}</Text>
      )
    : label;

  const canCreateJob =
    currentUser?.isAdmin ||
    currentUser?.isSuperUser ||
    currentUser?.isAccountManager ||
    currentUser?.isCustomer ||
    currentUser?.isInternalCoordinator;

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          position: "absolute",
          backgroundColor: android ? "#b91c1c" : "#ef4444",
          height: android ? 100 + Math.max(0, fontScale - 1) * 40 : 90,
          paddingBottom: 15,
          paddingTop: 10,
          borderTopWidth: 0,
        },
        tabBarActiveTintColor: "#fff",
        tabBarInactiveTintColor: "#fff",
        tabBarLabelPosition: "below-icon",
        tabBarLabelStyle: { fontSize: 12 },
      }}
    >
      <Tabs.Protected guard={canUseOperations(currentUser)}>
        <Tabs.Screen
          name="jobs"
          options={{
            tabBarLabel: tabLabel("Home"),
            tabBarIcon: ({ color }) => <Ionicons name="home" size={24} color={color} />,
          }}
        />
        <Tabs.Screen
          name="create"
          options={{
            headerShown: true,
            title: "New Job",
            tabBarLabel: tabLabel("New Job"),
            href: canCreateJob ? undefined : null,
            tabBarIcon: ({ color }) => <MaterialIcons name="work-outline" size={26} color={color} />,
          }}
        />
      </Tabs.Protected>
      <Tabs.Protected guard={canUseNativeScheduler(currentUser)}>
        <Tabs.Screen
          name="schedule"
          options={{
            tabBarLabel: tabLabel("Scheduler"),
            tabBarStyle: { display: "none" },
            tabBarIcon: ({ color }) => <Ionicons name="calendar-outline" size={24} color={color} />,
          }}
        />
      </Tabs.Protected>
      <Tabs.Screen
        name="more"
        options={{
          tabBarLabel: tabLabel("More"),
          tabBarIcon: ({ color }) => <Ionicons name="ellipsis-horizontal-circle" size={24} color={color} />,
        }}
      />
    </Tabs>
  );
}
