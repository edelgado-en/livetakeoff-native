import { Tabs } from "expo-router";
import { useContext } from "react";
import { Ionicons, MaterialIcons } from "@expo/vector-icons";
import { Platform } from "react-native";

import { AuthContext } from "../../providers/AuthProvider";
import { canUseOperations, canUseNativeScheduler } from "../../utils/moduleAccess";

export default function TabsLayout() {
  const { currentUser } = useContext(AuthContext);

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
          backgroundColor: "#ef4444",
          height: Platform.OS === "ios" ? 90 : 100,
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
            tabBarLabel: "Home",
            tabBarIcon: ({ color }) => <Ionicons name="home" size={24} color={color} />,
          }}
        />
        <Tabs.Screen
          name="create"
          options={{
            headerShown: true,
            title: "New Job",
            href: canCreateJob ? undefined : null,
            tabBarIcon: ({ color }) => <MaterialIcons name="work-outline" size={26} color={color} />,
          }}
        />
      </Tabs.Protected>
      <Tabs.Protected guard={canUseNativeScheduler(currentUser)}>
        <Tabs.Screen
          name="schedule"
          options={{
            tabBarLabel: "Scheduler",
            tabBarStyle: { display: "none" },
            tabBarIcon: ({ color }) => <Ionicons name="calendar-outline" size={24} color={color} />,
          }}
        />
      </Tabs.Protected>
      <Tabs.Screen
        name="more"
        options={{
          tabBarLabel: "More",
          tabBarIcon: ({ color }) => <Ionicons name="ellipsis-horizontal-circle" size={24} color={color} />,
        }}
      />
    </Tabs>
  );
}
