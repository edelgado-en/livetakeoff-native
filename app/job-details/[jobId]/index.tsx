import { captureTime, createPhotoSelection, uploadPhotoSelection, uploadErrorStatus, PhotoSelection, SelectedPhoto } from '../../../utils/photoUpload';
import { usePhotoUploads } from '../../../providers/PhotoUploadProvider';
import PendingJobPhotos from '../../../components/PendingJobPhotos';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Dimensions,
  useWindowDimensions,
  RefreshControl,
  TouchableOpacity,
  Alert,
  Image,
  Linking,
  KeyboardAvoidingView,
  Platform,
  FlatList,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  useEffect,
  useState,
  useContext,
  useMemo,
  useRef,
  useCallback,
} from "react";

import SimpleMessage from "../../../components/NotificationMessage";

import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from "react-native-safe-area-context";
import LottieView from "lottie-react-native";
import { Button, IconButton } from "react-native-paper";
import { Feather } from "@expo/vector-icons";
import { Modal } from "react-native";
import { TextInput as PaperTextInput } from "react-native-paper";
import { useFocusEffect } from "@react-navigation/native";
import * as ImagePicker from "expo-image-picker";

import { GestureHandlerRootView } from "react-native-gesture-handler";

import UserAvatar from "../../../components/UserAvatar";

import httpService from "../../../services/httpService";

import JobCommentsPreview from "../../../components/JobCommentsPreview";
import InfoTable from "../../../components/job-info";
import ImageGallery from "../../../components/ImageGallery";
import ServiceGallery from "../../../components/ServiceGallery";
import JobStatusSteps from "../../../components/JobStatusSteps";
import PriceBreakdown from "../../../components/PriceBreakdown";

import { AuthContext } from "../../../providers/AuthProvider";

const { width: screenWidth } = Dimensions.get("window");
const isTablet = screenWidth >= 768; // Tailwind's md breakpoint

import { cropTextForDevice } from "../../../utils/textUtils";

type DocType = "I" | "O" | "W";

type DocumentItem = {
  id: string | number;
  name: string;
  file: string; // Cloudinary delivery URL
  file_type: DocType;
  created_at?: string | Date;
  expiration_date?: string | Date;
};

type FlightInfo = {
  status?: string;
  progress_percent?: number;
  arrival_delay?: number;
  origin?: {
    code?: string;
    city?: string;
    timezone?: string;
  };
  destination?: {
    code?: string;
    city?: string;
    timezone?: string;
  };
  local_scheduled_off?: string;
  local_estimated_off?: string;
  local_scheduled_on?: string;
  local_estimated_on?: string;
};

const getFlightStatusStyle = (status?: string) => {
  switch (status) {
    case "Scheduled":
      return {
        borderColor: "#2563EB",
        color: "#2563EB",
        backgroundColor: "#EFF6FF",
      };
    case "Arrived":
      return {
        borderColor: "#059669",
        color: "#059669",
        backgroundColor: "#ECFDF5",
      };
    case "En Route":
      return {
        borderColor: "#D97706",
        color: "#D97706",
        backgroundColor: "#FFFBEB",
      };
    default:
      return {
        borderColor: "#CBD5E1",
        color: "#475569",
        backgroundColor: "#F8FAFC",
      };
  }
};

const FlightInfoSection = ({
  flights,
  isTablet,
}: {
  flights: FlightInfo[];
  isTablet: boolean;
}) => {
  if (!flights?.length) return null;

  const safeText = (value?: string | null) => value || "Not specified";

  return (
    <View style={flightStyles.card}>
      <Text
        style={{
          fontSize: 16,
          fontWeight: "500",
          color: "#111827",
          marginBottom: 12,
        }}
      >
        Flights
      </Text>

      {flights.map((flight, index) => {
        const progress = Math.max(
          0,
          Math.min(100, Number(flight.progress_percent || 0)),
        );
        const statusStyle = getFlightStatusStyle(flight.status);

        return (
          <View
            key={`${flight.origin?.code || "origin"}-${flight.destination?.code || "destination"}-${index}`}
            style={[
              flightStyles.flightCard,
              index === flights.length - 1 && { marginBottom: 0 },
            ]}
          >
            <View style={flightStyles.topRow}>
              <Text style={flightStyles.routeLabel}>Route</Text>
              <View style={[flightStyles.statusPill, statusStyle]}>
                <Text
                  style={[
                    flightStyles.statusText,
                    { color: statusStyle.color },
                  ]}
                >
                  {flight.status || "Unknown"}
                </Text>
              </View>
            </View>

            <View style={flightStyles.routeRow}>
              <Text style={flightStyles.airportCode}>
                {safeText(flight.origin?.code)}
              </Text>

              <View style={flightStyles.progressWrap}>
                <View style={flightStyles.progressTrack}>
                  <View
                    style={[
                      flightStyles.progressFill,
                      { width: `${progress}%` },
                    ]}
                  />
                </View>
                <Text style={flightStyles.progressText}>
                  {progress}% complete
                </Text>
              </View>

              <Text style={flightStyles.airportCode}>
                {safeText(flight.destination?.code)}
              </Text>
            </View>

            <View
              style={[
                flightStyles.detailsGrid,
                isTablet && flightStyles.detailsGridTablet,
              ]}
            >
              <View style={flightStyles.detailBox}>
                <Text style={flightStyles.sectionTitle}>Departure</Text>
                <Text style={flightStyles.cityText}>
                  {safeText(flight.origin?.city)}
                </Text>
                <Text style={flightStyles.timezoneText}>
                  {safeText(flight.origin?.timezone)}
                </Text>

                <View style={flightStyles.timeRow}>
                  <View style={flightStyles.timeCol}>
                    <Text style={flightStyles.timeLabel}>Scheduled</Text>
                    <Text style={flightStyles.timeValue}>
                      {safeText(flight.local_scheduled_off)}
                    </Text>
                  </View>

                  <View style={flightStyles.timeCol}>
                    <Text style={flightStyles.timeLabel}>Est. Takeoff</Text>
                    <Text style={flightStyles.timeValue}>
                      {safeText(flight.local_estimated_off)}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={flightStyles.detailBox}>
                <View style={flightStyles.arrivalHeader}>
                  <Text style={flightStyles.sectionTitle}>Arrival</Text>

                  {Number(flight.arrival_delay || 0) > 0 && (
                    <View style={flightStyles.delayPill}>
                      <Text style={flightStyles.delayText}>Delayed</Text>
                    </View>
                  )}
                </View>

                <Text style={flightStyles.cityText}>
                  {safeText(flight.destination?.city)}
                </Text>
                <Text style={flightStyles.timezoneText}>
                  {safeText(flight.destination?.timezone)}
                </Text>

                <View style={flightStyles.timeRow}>
                  <View style={flightStyles.timeCol}>
                    <Text style={flightStyles.timeLabel}>Scheduled</Text>
                    <Text style={flightStyles.timeValue}>
                      {safeText(flight.local_scheduled_on)}
                    </Text>
                  </View>

                  <View style={flightStyles.timeCol}>
                    <Text style={flightStyles.timeLabel}>Est. Landing</Text>
                    <Text style={flightStyles.timeValue}>
                      {safeText(flight.local_estimated_on)}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );
};

export default function JobDetailsScreen() {
  const { jobId } = useLocalSearchParams();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { currentUser } = useContext(AuthContext);

  const [isModalVisible, setModalVisible] = useState(false);
  const [isCancelModalVisible, setCancelModalVisible] = useState(false);
  const [isReturnJobModalVisible, setReturnJobModalVisible] = useState(false);
  const [isCompleteJobModalVisible, setCompleteJobModalVisible] =
    useState(false);

  const [isInitialInspectionModalVisible, setInitialInspectionModalVisible] =
    useState(false);

  const [isTailDetailsModalVisible, setTailDetailsModalVisible] =
    useState(false);

  const [
    isInspectionChecklistModalVisible,
    setInspectionChecklistModalVisible,
  ] = useState(false);
  const [inspectionComment, setInspectionComment] = useState("");
  const [inspectionPerformedBy, setInspectionPerformedBy] = useState("");
  const [globalInspectionChecklist, setGlobalInspectionChecklist] = useState(
    [],
  );
  const [showChecklist, setShowChecklist] = useState(false);

  const [showNotificationMessage, setShowNotificationMessage] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState("");
  const [notificationType, setNotificationType] = useState("success"); // "success" | "error" | "info"

  const inputRef = useRef<PaperTextInput>(null);
  const [newComment, setNewComment] = useState("");
  const [commentsRefreshKey, setCommentsRefreshKey] = useState(0);

  const [returnJobComment, setReturnJobComment] = useState("");

  const [refreshing, setRefreshing] = useState(false);
  const [job, setJob] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [photos, setPhotos] = useState([]);
  const uploadQueue = usePhotoUploads();
  const displayedPhotos = Array.from(new Map([
    ...uploadQueue.selections.filter(selection => selection.jobId === String(jobId)).flatMap(selection => selection.photos),
    ...photos,
  ].map(photo => [photo.id, photo])).values());
  const [images, setImages] = useState<string[]>([]);
  const [imageUploadLoading, setImageUploadLoading] = useState(false);
  const [photoUploadStatus, setPhotoUploadStatus] = useState("");
  const photoSelection = useRef<PhotoSelection | null>(null);
  const photoUploadBusy = useRef(false);
  const photoMetadata = useRef<Record<string, SelectedPhoto>>({});

  const [cancelLoading, setCancelLoading] = useState(false);

  const [returnJobLoading, setReturnJobLoading] = useState(false);

  const [completeJobLoading, setCompleteJobLoading] = useState(false);

  const [startJobLoading, setStartJobLoading] = useState(false);

  const [priceBreakdown, setPriceBreakdown] = useState(null);

  const [isVendorAccepted, setIsVendorAccepted] = useState(false);

  const [photosCount, setPhotosCount] = useState(0);
  const [numberOfPeople, setNumberOfPeople] = useState(0);
  const [hoursWorked, setHoursWorked] = useState(0);
  const [minutesWorked, setMinutesWorked] = useState(0);
  const [otherPMsWorkingOnIt, setOtherPMsWorkingOnIt] = useState(false);

  const [serviceActivities, setServiceActivities] = useState([]);

  const [tailDetails, setTailDetails] = useState(null);

  const [flights, setFlights] = useState([]);

  const isTablet = width >= 768;

  const getStatusStyle = (status: string) => {
    switch (status) {
      case "A":
        return { backgroundColor: "#60a5fa" }; // bg-blue-400
      case "S":
        return { backgroundColor: "#f59e0b" }; // bg-yellow-500
      case "U":
        return { backgroundColor: "#6366f1" }; // bg-indigo-500
      case "W":
      case "C":
        return { backgroundColor: "#10B981" }; // bg-green-500
      case "T":
        return { backgroundColor: "#4b5563" }; // bg-gray-600
      case "R":
        return { backgroundColor: "#8b5cf6" }; // bg-purple-500
      case "I":
        return { backgroundColor: "#3b82f6" }; // bg-blue-500
      default:
        return { backgroundColor: "#6b7280" }; // default gray
    }
  };

  const getStatusLabel = (status: string) => {
    switch (status) {
      case "A":
        return "Confirmed";
      case "S":
        return "Assigned";
      case "U":
        return "Submitted";
      case "W":
        return "In Progress";
      case "C":
        return "Completed";
      case "T":
        return "Canceled";
      case "R":
        return "Review";
      case "I":
        return "Invoiced";
      default:
        return "Unknown";
    }
  };

  useEffect(() => {
    if (isModalVisible) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 250);
    }
  }, [isModalVisible]);

  useEffect(() => {
    getTailFlightInfo();
  }, []);

  useFocusEffect(
    useCallback(() => {
      const fetchJob = async () => {
        try {
          const response = await httpService.get(`/jobs/${jobId}/`);

          //check if Vendor Accepted or Accepted tag exists in response.tags. If yes, set isVendorAccepted to true
          const vendorAcceptedTag = response.tags?.find(
            (tag) =>
              tag.tag_short_name === "Vendor Accepted" ||
              tag.tag_short_name === "Accepted",
          );

          if (vendorAcceptedTag) {
            setIsVendorAccepted(true);
          }

          setJob(response);

          setCommentsRefreshKey((prev) => prev + 1);

          const response2 = await httpService.post("/tail-service-history", {
            tail_number: response.tailNumber,
          });

          //iterate through response2.data.results and remove duplicates entry.
          //A duplicate entry has the same service name and the same purchase order number
          const uniqueServiceActivities = [];

          for (let i = 0; i < response2.results.length; i++) {
            const serviceActivity = response2.results[i];
            const found = uniqueServiceActivities.some(
              (el) =>
                el.service_name === serviceActivity.service_name &&
                el.purchase_order === serviceActivity.purchase_order,
            );

            if (!found) {
              uniqueServiceActivities.push(serviceActivity);
            }
          }

          setServiceActivities(uniqueServiceActivities);

          try {
            const response3 = await httpService.post("/tail-note-lookup", {
              jobId: jobId,
            });

            setTailDetails(response3);
          } catch (err) {
            setTailDetails(null);
          }
        } catch (err) {
          console.error("Failed to fetch job", err);
        } finally {
          setLoading(false);
        }
      };

      fetchJob();
    }, [jobId]),
  );

  useFocusEffect(
    useCallback(() => {
      if (!jobId) return;
      fetchPhotos();
    }, [jobId]),
  );

  useFocusEffect(
    useCallback(() => {
      if (!jobId) return;

      if (currentUser.canSeePrice) {
        fetchPriceBreakdown();
      }
    }, [jobId]),
  );

  const saveComment = async () => {
    if (!newComment.trim()) return;

    try {
      await httpService.post(`/job-comments/${jobId}/`, {
        comment: newComment,
        isPublic: true,
      });

      setNewComment("");
      setModalVisible(false);

      setCommentsRefreshKey((prev) => prev + 1);

      setShowNotificationMessage(true);
      setNotificationMessage("Comment posted!");
      setTimeout(() => {
        setShowNotificationMessage(false);
        setNotificationMessage("");
      }, 3000);
    } catch (error) {
      Alert.alert("Error", "Failed to post comment. Please try again.");
    }
  };

  const getTailFlightInfo = async () => {
    try {
      const response = await httpService.get(`/jobs/flights/${jobId}/`);

      setFlights(response?.data || response || []);
    } catch (err) {
      setFlights([]);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    setLoading(true);

    try {
      const response = await httpService.get(`/jobs/${jobId}/`);
      setJob(response);

      await getTailFlightInfo();

      const photosResponse = await httpService.get(`/job-photos/${jobId}/`);
      setPhotos(photosResponse.results || []);

      setCommentsRefreshKey((prev) => prev + 1);

      if (currentUser.canSeePrice) {
        try {
          const priceResponse = await httpService.get(
            `/jobs/price-breakdown/${jobId}/`,
          );
          setPriceBreakdown(priceResponse);
        } catch (error) {
          console.error("Failed to fetch price breakdown", error);
        }
      }
    } catch (error) {
      console.error("Refresh failed:", error);
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  };

  const fetchPhotos = async () => {
    const alreadyConfirmed = uploadQueue.selections.filter(selection => selection.jobId === String(jobId)).flatMap(selection => selection.photos.map(photo => String(photo.id)));
    try {
      const response = await httpService.get(`/job-photos/${jobId}/`);
      setPhotos(response.results || []);
      await uploadQueue.galleryRefreshed(String(jobId), alreadyConfirmed);
    } catch (err) {
      console.error("Failed to fetch photos", err);
    }
  };

  const fetchPriceBreakdown = async () => {
    try {
      const response = await httpService.get(`/jobs/price-breakdown/${jobId}/`);
      setPriceBreakdown(response);
    } catch (error) {
      console.error("Failed to fetch price breakdown", error);
    }
  };

  const uploadWithAppOpen = async () => {
    if (photoUploadBusy.current || images.length === 0) return;
    photoUploadBusy.current = true;
    setImageUploadLoading(true);
    const selection = photoSelection.current || createPhotoSelection(images.map(uri => photoMetadata.current[uri] || { uri }));
    photoSelection.current = selection;
    const owner = uploadQueue.owner;
    try {
      await uploadPhotoSelection(String(jobId), selection, setPhotoUploadStatus, () => {
        if (!owner || uploadQueue.owner !== owner) throw new Error('Photo upload account changed');
      });
      setImages([]);
      photoSelection.current = null;
      photoMetadata.current = {};
      if (selection.entries.some(entry => entry.fallback)) Alert.alert("Photos uploaded", "Some photos were uploaded at their original size because compression was unavailable.");
    } catch (error) {
      setImages(selection.entries.filter(entry => !entry.done).map(entry => entry.original.uri));
      if (!selection.started) photoSelection.current = null;
      const status = uploadErrorStatus(error);
      Alert.alert("Upload incomplete", status === 406
        ? "This job has reached its photo limit. Your remaining photos are still selected."
        : status === 403 ? "You do not have permission to upload photos for this job."
        : "Your remaining photos are still selected. Tap Retry upload to continue.");
      setPhotoUploadStatus(`${selection.entries.filter(entry => entry.done).length}/${selection.entries.length} saved. Retry to finish uploading.`);
    } finally {
      fetchPhotos();
      photoUploadBusy.current = false;
      setImageUploadLoading(false);
    }
  };

  const handleUploadPictures = async () => {
    if (photoUploadBusy.current || images.length === 0) return;
    if (photoSelection.current) { await uploadWithAppOpen(); return; }
    photoUploadBusy.current = true;
    setImageUploadLoading(true);
    setPhotoUploadStatus('Saving selected photos on this phone…');
    try {
      await uploadQueue.enqueue(String(jobId), job?.tailNumber || `Job ${jobId}`, images.map(uri => photoMetadata.current[uri] || { uri }));
      setImages([]);
      photoMetadata.current = {};
      setPhotoUploadStatus('');
    } catch {
      setPhotoUploadStatus('Your photos are still selected. Retry, or upload with the app open.');
      Alert.alert('Could not save photos for background upload', 'Your selected photos have not been removed. You can retry or upload with LiveTakeoff open.', [
        { text: 'Keep selected', style: 'cancel' },
        { text: 'Upload with app open', onPress: () => { void uploadWithAppOpen(); } },
      ]);
    } finally {
      photoUploadBusy.current = false;
      setImageUploadLoading(false);
    }
  };

  const canCompleteJob = async () => {
    setCompleteJobModalVisible(true);

    try {
      const response = await httpService.get(`/jobs/can-complete/${jobId}/`);

      setOtherPMsWorkingOnIt(response.other_pms_working_on_it);
      setPhotosCount(response.photos_count);
      setHoursWorked(response.hours);
      setMinutesWorked(response.minutes);
    } catch (error) {
      Alert.alert(
        "Error",
        "Failed to verify if job can be completed. Please try again.",
      );
    }
  };

  const handleAcceptJob = async () => {
    try {
      await httpService.get(`/jobs/accept/${jobId}/`);

      setShowNotificationMessage(true);
      setNotificationMessage("Job Accepted!");
      setTimeout(() => {
        setShowNotificationMessage(false);
        setNotificationMessage("");
      }, 3000);

      setIsVendorAccepted(true);

      onRefresh();
    } catch (err) {
      Alert.alert("Error", "Failed to accept job. Please try again.");
    }
  };

  const handleNothingToReport = () => {
    if (inspectionPerformedBy.trim() === "") {
      Alert.alert(
        "Please enter the name of the person performing the inspection.",
      );
      return;
    }
    handleStartJob(null);
  };

  const handlePreExistingConditionToReport = async () => {
    if (inspectionPerformedBy.trim() === "") {
      Alert.alert(
        "Please enter the name of the person performing the inspection.",
      );
      return;
    }
    if (inspectionComment.trim() === "") {
      Alert.alert("Please enter a comment to report pre-existing condition.");
      return;
    }

    try {
      const response = await httpService.post(`/job-comments/${jobId}/`, {
        comment: inspectionComment,
        isPublic: true,
        sendEmail: true,
      });

      handleStartJob(response.id);
    } catch (error) {
      Alert.alert(
        "Error",
        "Failed to report pre-existing condition. Please try again.",
      );
      return;
    }
  };

  const handleCompleteNothingToReport = () => {
    if (!inspectionPerformedBy.trim()) {
      Alert.alert("Validation", "Please enter who performed the inspection.");
      return;
    }

    // validate number of people is specified and is a positive number
    if (numberOfPeople <= 0) {
      Alert.alert("Error", "Please specify valid number of people.");
      return;
    }

    // No extra comment needed; just complete
    handleCompleteJob(null);
  };

  const handleReportConcern = async () => {
    if (!inspectionPerformedBy.trim()) {
      Alert.alert("Validation", "Please enter who performed the inspection.");
      return;
    }
    if (!inspectionComment.trim()) {
      Alert.alert(
        "Validation",
        "Please add a brief note describing the issue.",
      );
      return;
    }

    // validate number of people is specified and is a positive number
    if (numberOfPeople <= 0) {
      Alert.alert("Error", "Please specify valid number of people.");
      return;
    }

    try {
      // Post the concern as a public job comment
      const response = await httpService.post(`/job-comments/${jobId}/`, {
        comment: inspectionComment,
        isPublic: true,
        sendEmail: true,
      });

      handleCompleteJob(response.id);
    } catch (e) {
      Alert.alert("Error", "Failed to post your concern. You can try again.");
      return;
    }
  };

  const handleStartJob = async (commentId: number | null) => {
    setStartJobLoading(true);

    try {
      await httpService.patch(`/jobs/${jobId}/`, {
        status: "W",
        inspection_performed_by: inspectionPerformedBy,
        initial_issue_comment_id: commentId,
      });

      setShowNotificationMessage(true);
      setNotificationMessage("Job Started!");
      setTimeout(() => {
        setShowNotificationMessage(false);
        setNotificationMessage("");
      }, 3000);

      onRefresh();
    } catch (error) {
      Alert.alert("Error", "Failed to start job. Please try again.");
    } finally {
      setStartJobLoading(false);
      setInitialInspectionModalVisible(false);
    }
  };

  const handleCompleteJob = async (commentId: number | null) => {
    setCompleteJobLoading(true);

    const totalMinutes = hoursWorked * 60 + minutesWorked;
    const totalHours = totalMinutes / 60;
    const laborTime = totalHours * numberOfPeople;

    const request = {
      status: "C",
      hours_worked: hoursWorked,
      minutes_worked: minutesWorked,
      number_of_workers: numberOfPeople,
      labor_time: laborTime,
      final_inspection_done_by: inspectionPerformedBy,
      final_concern_comment_id: commentId,
    };

    try {
      httpService.patch(`/jobs/${jobId}/`, request);

      router.push("/jobs");
    } catch (error) {
      Alert.alert("Error", "Failed to complete job. Please try again.");
    } finally {
      setCompleteJobLoading(false);
      setCompleteJobModalVisible(false);
    }
  };

  const handleReturnJob = async () => {
    setReturnJobLoading(true);

    const data = {
      comment: returnJobComment,
    };

    try {
      await httpService.post(`/jobs/return/${jobId}/`, data);

      onRefresh();

      router.push("/jobs");
    } catch (error) {
      Alert.alert("Error", "Failed to return job. Please try again.");
    } finally {
      setReturnJobLoading(false);
      setReturnJobModalVisible(false);
      setReturnJobComment("");
    }
  };

  const handleCancelJob = async () => {
    setCancelLoading(true);

    try {
      await httpService.patch(`/jobs/${jobId}/`, { status: "T" });

      onRefresh();

      setShowNotificationMessage(true);
      setNotificationMessage("Job Canceled!");
      setTimeout(() => {
        setShowNotificationMessage(false);
        setNotificationMessage("");
      }, 3000);
    } catch (error) {
      Alert.alert("Error", "Failed to cancel job. Please try again.");
    } finally {
      setCancelLoading(false);
      setCancelModalVisible(false);
    }
  };

  const handleConfirmJob = async () => {
    setLoading(true);
    try {
      await httpService.patch(`/jobs/${jobId}/`, { status: "A" });

      onRefresh();

      setShowNotificationMessage(true);
      setNotificationMessage("Job Confirmed!");
      setTimeout(() => {
        setShowNotificationMessage(false);
        setNotificationMessage("");
      }, 3000);
    } catch (error) {
      Alert.alert("Error", "Failed to confirm job. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleOpenInitialInspectionModal = async () => {
    setInitialInspectionModalVisible(true);
    setInspectionPerformedBy("");
    setInspectionComment("");

    try {
      const response = await httpService.post(`/global-inspection-checklist`, {
        inspection_type: "I",
      });

      const items = response.results
        .flatMap((item) => (item.item_description || "").split(/\r?\n/))
        .map((s) => s.trim())
        .filter((s) => s.length > 0);

      setGlobalInspectionChecklist(items);
    } catch {
      Alert.alert("Unable to fetch global inspection checklist.");
    }
  };

  const pickImages = async () => {
    if (photoUploadBusy.current || photoSelection.current) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, 25 - images.length),
      quality: 1,
      exif: true,
    });

    if (!result.canceled) {
      const uris = result.assets.map((asset) => asset.uri);
      if (uris.length + images.length > 25) {
        Alert.alert("Error", "You can only upload up to 25 pictures.");
        return;
      }

      result.assets.forEach(asset => {
        // Retain only capture time, not the picker EXIF object or its GPS fields.
        photoMetadata.current[asset.uri] = { uri: asset.uri, name: asset.fileName || undefined, type: asset.mimeType, takenAt: captureTime(asset.exif) };
      });
      setImages((prev) => [...prev, ...uris]);
    }
  };

  const removeImage = (uri: string) => {
    if (photoUploadBusy.current || photoSelection.current) return;
    Alert.alert("Remove Image", "Are you sure you want to remove this image?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => setImages((prev) => prev.filter((img) => img !== uri)),
      },
    ]);
  };

  const handleRemoveService = async (id: number) => {
    setJob((prev) => ({
      ...prev,
      service_assignments: prev.service_assignments.filter(
        (service) => service.id !== id,
      ),
    }));
  };

  const handleSetNumberOfPeople = (value) => {
    //it can only be a positive number
    if (value >= 0) {
      setNumberOfPeople(value);
    }
  };

  const handleSetHoursWorked = (value) => {
    //it can only be a positive number
    if (value >= 0) {
      //value can only be an integer
      value = Math.floor(value);

      setHoursWorked(value);
    }
  };

  const handleSetMinutesWorked = (value) => {
    //it can only be a positive number
    if (value >= 0 && value < 60) {
      value = Math.floor(value);
      setMinutesWorked(value);
    }
  };

  const downloadFile = (item: DocumentItem) => {
    const fileUrl =
      "https://res.cloudinary.com/datidxeqm/" + item.file + "?dl=true";

    Linking.openURL(fileUrl).catch(() => {
      Alert.alert("Error", "Failed to open the document.");
    });
  };

  const renderServiceActivity = ({ item }: any) => (
    <View style={styles.itemContainer}>
      {/* Top row: date + PO link */}
      <View style={styles.rowBetween}>
        <Text style={styles.timestamp}>{item.timestamp}</Text>

        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => router.push(`/job-details/${item.job_id}/`)}
          style={styles.linkButton}
          activeOpacity={0.7}
        >
          <Text style={styles.linkText}>{item.purchase_order}</Text>
        </TouchableOpacity>
      </View>

      {/* Service name */}
      <Text style={styles.serviceName}>{item.service_name}</Text>

      {/* Meta row */}
      <View style={styles.metaRow}>
        <View style={styles.airportPill}>
          <Text style={styles.airportPillText}>{item.airport_name}</Text>
        </View>

        <Text style={styles.fboText}>{item.fbo_name}</Text>

        <Text style={styles.tailText}>{item.tail_number}</Text>
      </View>
    </View>
  );

  if (!currentUser) return null;

  if (loading || !job) {
    return (
      <View style={styles.loadingContainer}>
        <LottieView
          source={require("../../../assets/animations/progress-bar.json")}
          autoPlay
          loop
          style={{ width: 150, height: 150 }}
        />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <SimpleMessage
        visible={showNotificationMessage}
        text={notificationMessage}
        type={notificationType}
        position="top" // or "bottom"
      />
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
      >
        {/* Header Row */}
        <View style={styles.header}>
          <TouchableOpacity
            style={[styles.backButton, { marginLeft: isTablet ? 0 : 7 }]}
            onPress={() => router.push("/jobs")}
          >
            <Ionicons name="arrow-back" size={20} color="#4B5563" />
          </TouchableOpacity>

          <View style={styles.jobTitleContainer}>
            <Text style={styles.tailNumber}>
              {job.tailNumber}
              {tailDetails && (
                <TouchableOpacity
                  onPress={() => setTailDetailsModalVisible(true)}
                >
                  <Text
                    style={{
                      marginLeft: 10,
                      position: "relative",
                      top: 4,
                      color: "#3B82F6",
                      fontSize: 17,
                      fontWeight: "700",
                    }}
                  >
                    Key Location
                  </Text>
                </TouchableOpacity>
              )}
            </Text>
            {!currentUser.isExternalProjectManager && (
              <Text style={styles.customerName}>
                {cropTextForDevice(job.customer.name, 40)}
              </Text>
            )}
          </View>

          <Text style={[styles.statusPill, getStatusStyle(job.status)]}>
            {getStatusLabel(job.status)}
          </Text>
        </View>

        <View style={styles.tagContainer}>
          {job.tags?.map((tag) => {
            const tagStyle = getTagStyle(tag.tag_color);
            return (
              <View
                key={tag.id}
                style={[styles.tag, { borderColor: tagStyle.borderColor }]}
              >
                <Text style={[styles.tagText, { color: tagStyle.color }]}>
                  {tag.tag_short_name}
                </Text>
              </View>
            );
          })}
        </View>

        {currentUser.isCustomer &&
          (job.status === "U" || job.status === "A") && (
            <View style={[styles.fullWidthContainer, { marginBottom: 6 }]}>
              <Button
                onPress={() => setCancelModalVisible(true)}
                labelStyle={styles.cancelLabel}
                mode="text"
                contentStyle={{ justifyContent: "flex-end" }}
              >
                Cancel Job
              </Button>
              {job.status === "U" && currentUser.canConfirmJobs && (
                <TouchableOpacity
                  onPress={handleConfirmJob}
                  style={{
                    backgroundColor: "#ffffff",
                    borderWidth: 1,
                    borderColor: "#D1D5DB", // Tailwind gray-300
                    borderRadius: 8,
                    paddingVertical: 8,
                    paddingHorizontal: 12,
                    marginLeft: 6,
                    flexDirection: "row",
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 15,
                      color: "#3B82F6",
                      fontWeight: "500",
                      marginLeft: 4,
                    }}
                  >
                    Confirm Job
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

        {!currentUser.isCustomer && (
          <>
            {job.status === "U" && (
              <View style={[styles.fullWidthContainer, { marginBottom: 6 }]}>
                <Button
                  onPress={handleConfirmJob}
                  labelStyle={styles.primaryButton}
                  mode="text"
                  contentStyle={{ justifyContent: "flex-end" }}
                >
                  Confirm Job
                </Button>
              </View>
            )}

            {job.status === "S" && (
              <View style={[styles.fullWidthContainer, { marginBottom: 6 }]}>
                {currentUser.isProjectManager && (
                  <>
                    <Button
                      onPress={() => setReturnJobModalVisible(true)}
                      labelStyle={styles.secondaryButton}
                      mode="text"
                      contentStyle={{ justifyContent: "flex-end" }}
                    >
                      <Text style={styles.buttonText}>Return Job</Text>
                    </Button>
                    {currentUser.canAcceptJobs && (
                      <>
                        {isVendorAccepted ? (
                          <Button
                            onPress={handleOpenInitialInspectionModal}
                            labelStyle={styles.primaryButton}
                            mode="text"
                            contentStyle={{ justifyContent: "flex-end" }}
                          >
                            Start Job
                          </Button>
                        ) : (
                          <Button
                            onPress={handleAcceptJob}
                            labelStyle={styles.primaryButton}
                            mode="text"
                          >
                            Accept Job
                          </Button>
                        )}
                      </>
                    )}

                    {!currentUser.canAcceptJobs && (
                      <Button
                        onPress={handleOpenInitialInspectionModal}
                        labelStyle={styles.primaryButton}
                        mode="text"
                        contentStyle={{ justifyContent: "flex-end" }}
                      >
                        Start Job
                      </Button>
                    )}
                  </>
                )}

                {!currentUser.isProjectManager && (
                  <Button
                    onPress={handleOpenInitialInspectionModal}
                    labelStyle={styles.primaryButton}
                    mode="text"
                    contentStyle={{ justifyContent: "flex-end" }}
                  >
                    Start Job
                  </Button>
                )}
              </View>
            )}

            {job.status === "W" && (
              <View style={[styles.fullWidthContainer, { marginBottom: 6 }]}>
                <Button
                  onPress={() => canCompleteJob()}
                  labelStyle={styles.primaryButton}
                  mode="text"
                  contentStyle={{ justifyContent: "flex-end" }}
                >
                  Complete Job
                </Button>
              </View>
            )}
          </>
        )}

        {/* Job Info */}
        {isTablet ? (
          <View style={{ flexDirection: "row", gap: 6 }}>
            <View style={[styles.card, { flex: 4 }]}>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <Text style={styles.cardTitle}>Job Info</Text>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                  <Text style={{ fontSize: 14, color: "#374151" }}>
                    {job.purchase_order}
                  </Text>

                  {currentUser.isCustomer && (
                    <TouchableOpacity
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        marginLeft: 12,
                        backgroundColor: "#fff",
                        borderWidth: 1,
                        borderColor: "#6B7280",
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                      onPress={() => {
                        setNewComment("");
                        setModalVisible(true);
                      }}
                    >
                      <Feather name="edit-2" size={16} color="#6B7280" />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <InfoTable job={job} />
            </View>

            <View style={[styles.card, { flex: 1 }]}>
              <JobStatusSteps jobId={job.id} jobCurrentStatus={job.status} />
            </View>
          </View>
        ) : (
          <View style={styles.card}>
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <Text style={styles.cardTitle}>Job Info</Text>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <Text style={{ fontSize: 14, color: "#374151" }}>
                  {job.purchase_order}
                </Text>

                {currentUser.isCustomer && (
                  <TouchableOpacity
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 16,
                      marginLeft: 12,
                      backgroundColor: "#fff",
                      borderWidth: 1,
                      borderColor: "#6B7280",
                      justifyContent: "center",
                      alignItems: "center",
                    }}
                    onPress={() => {
                      setNewComment("");
                      setModalVisible(true);
                    }}
                  >
                    <Feather name="edit-2" size={16} color="#6B7280" />
                  </TouchableOpacity>
                )}
              </View>
            </View>
            <InfoTable job={job} />
          </View>
        )}

        {/* Services */}
        <View style={styles.card}>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: job.service_assignments?.length > 0 ? 8 : 0,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 8,
              }}
            >
              <Text
                style={{ fontSize: 16, fontWeight: "500", color: "#111827" }}
              >
                Services
              </Text>
              <Text
                style={{
                  fontSize: 14,
                  color: "#6B7280",
                  marginLeft: 6,
                  position: "relative",
                  top: 1,
                }}
              >
                {job.service_assignments?.length}
              </Text>
            </View>
          </View>

          <ServiceGallery
            services={job.service_assignments}
            showRemove={
              currentUser.isCustomer &&
              (job.status === "A" || job.status === "U")
            }
            onRemove={handleRemoveService}
          />
        </View>

        {/* Comments */}
        <View style={styles.card}>
          <JobCommentsPreview jobId={job.id} refreshKey={commentsRefreshKey} />
        </View>

        {/* Flight information */}
        <FlightInfoSection flights={flights} isTablet={isTablet} />

        {/* Pictures */}
        <View style={styles.card}>
          {photoUploadStatus ? <Text accessibilityLiveRegion="polite" style={{ paddingVertical: 8, color: "#4B5563" }}>{photoUploadStatus}</Text> : null}
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  alignItems: "center",
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 16,
                      fontWeight: "500",
                      color: "#111827",
                    }}
                  >
                    Pictures
                  </Text>
                  <Text
                    style={{
                      fontSize: 14,
                      color: "#6B7280",
                      marginLeft: 6,
                      position: "relative",
                      top: 1,
                    }}
                  >
                    {displayedPhotos.length}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={pickImages}
                  disabled={!!photoSelection.current || imageUploadLoading}
                  style={{
                    backgroundColor: "#ffffff",
                    borderWidth: 1,
                    borderColor: "#D1D5DB", // Tailwind gray-300
                    borderRadius: 8,
                    paddingVertical: 6,
                    paddingHorizontal: 6,
                    flexDirection: "row",
                    alignItems: "center",
                  }}
                >
                  <Feather name="plus" size={16} color="#3B82F6" />
                  <Text
                    style={{
                      fontSize: 14,
                      color: "#3B82F6",
                      fontWeight: "500",
                      marginLeft: 4,
                    }}
                  >
                    Add
                  </Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.imageContainer}
              >
                {images.map((uri, index) => (
                  <View key={index} style={styles.imageWrapper}>
                    <Image source={{ uri }} resizeMethod="resize" style={styles.image} />
                    <IconButton
                      icon="close"
                      size={16}
                      onPress={() => removeImage(uri)}
                      disabled={!!photoSelection.current || imageUploadLoading}
                      style={styles.removeButton}
                      iconColor="#fff"
                    />
                  </View>
                ))}
              </ScrollView>

              {images.length > 0 && (
                <Button
                  mode="outlined"
                  style={[styles.outlinedButton, { marginBottom: 20 }]}
                  labelStyle={styles.buttonLabel}
                  onPress={handleUploadPictures}
                  disabled={imageUploadLoading}
                >
                  {imageUploadLoading ? 'Saving photos…' : photoSelection.current ? "Retry upload" : "Add photos to job"}
                </Button>
              )}

              <PendingJobPhotos jobId={String(jobId)} />
              <ImageGallery images={displayedPhotos} />
        </View>

        {/* {currentUser.canSeePrice &&
          (!currentUser.isExternalProjectManager ||
            (jobDetails.status !== "C" && jobDetails.status !== "I")) */}

        {/* Price Breakdown */}
        {priceBreakdown &&
          currentUser.canSeePrice &&
          (!currentUser.isExternalProjectManager ||
            (job.status !== "C" && job.status !== "I")) && (
            <PriceBreakdown
              priceBreakdown={priceBreakdown}
              jobDetails={job}
              currentUser={currentUser}
            />
          )}

        {serviceActivities?.length > 0 && (
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardHeaderText}>
                Found {serviceActivities.length} previous services
              </Text>
            </View>

            <FlatList
              data={serviceActivities}
              keyExtractor={(item) => String(item.id)}
              renderItem={renderServiceActivity}
              ItemSeparatorComponent={() => <View style={styles.separator} />}
              contentContainerStyle={styles.listContent}
              scrollEnabled={false} // <- disables inner scrolling
              nestedScrollEnabled // helps Android nested gestures
              removeClippedSubviews={false} // safer when nested
            />
          </View>
        )}
      </ScrollView>

      {/* Add Comment modal */}
      <Modal
        visible={isModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setModalVisible(false)}
      >
        {/* Backdrop */}
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />
        <GestureHandlerRootView
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <View style={styles.modalContainerWide}>
            <View style={styles.modalContainer}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 12,
                }}
              >
                <UserAvatar
                  avatar={currentUser.avatar}
                  initials={currentUser.initials}
                />
                <View style={{ flex: 1 }}>
                  <PaperTextInput
                    ref={inputRef}
                    label="Tell us what would you like to change..."
                    value={newComment}
                    onChangeText={setNewComment}
                    mode="outlined"
                    multiline
                    numberOfLines={5}
                    style={styles.textarea}
                    theme={{ colors: { outline: "#D1D5DB" } }}
                  />
                </View>
              </View>
              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.cancelButton}
                  onPress={() => setModalVisible(false)}
                >
                  <Text style={styles.cancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.postButton}
                  onPress={saveComment}
                >
                  <Text style={styles.postText}>Post</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </GestureHandlerRootView>
      </Modal>

      {/* Cancel Job Modal */}
      <Modal
        visible={isCancelModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => !cancelLoading && setCancelModalVisible(false)}
      >
        {/* Backdrop */}
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />
        <GestureHandlerRootView
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <View style={styles.modalContainerWide}>
            <View style={modalStyles.container}>
              {cancelLoading ? (
                <LottieView
                  source={require("../../../assets/animations/progress-bar.json")}
                  autoPlay
                  loop
                  style={{ width: 150, height: 150, alignSelf: "center" }}
                />
              ) : (
                <>
                  <Text style={modalStyles.title}>
                    Are you sure you want to cancel this job?
                  </Text>
                  <View style={modalStyles.buttonRow}>
                    <TouchableOpacity
                      style={[modalStyles.button, modalStyles.cancelButton]}
                      onPress={() => setCancelModalVisible(false)}
                    >
                      <Text style={modalStyles.cancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[modalStyles.button, modalStyles.deleteButton]}
                      onPress={handleCancelJob}
                    >
                      <Text style={modalStyles.deleteText}>Cancel Job</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </View>
        </GestureHandlerRootView>
      </Modal>

      {/* Tails Details Modal */}
      <Modal
        visible={isTailDetailsModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setTailDetailsModalVisible(false)}
      >
        {/* Backdrop */}
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />
        <GestureHandlerRootView
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <View style={styles.modalContainerWide}>
            <View style={modalStyles.container}>
              <Text style={modalStyles.title}>
                Key Location for {tailDetails?.tailNumber}
              </Text>
              <View>
                <Text style={[modalStyles.bodyText, { marginVertical: 20 }]}>
                  {tailDetails?.notes}
                </Text>
              </View>
              {tailDetails?.files?.length > 0 && (
                <Text style={modalStyles.subtitle}>Documents</Text>
              )}

              {tailDetails?.files?.map((item) => (
                <View key={item.id} style={styles.card}>
                  <View style={{ flex: 1 }}>
                    <View style={styles.row}>
                      <Text
                        style={styles.name}
                        numberOfLines={1}
                        ellipsizeMode="tail"
                      >
                        {item.name}
                      </Text>
                    </View>
                  </View>
                  <View style={styles.actionsCol}>
                    <TouchableOpacity
                      style={styles.actionBtn}
                      onPress={() => downloadFile(item)}
                    >
                      <Text style={styles.actionText}>Open</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}

              <View style={[modalStyles.buttonRow, { marginTop: 20 }]}>
                <TouchableOpacity
                  style={[modalStyles.button, modalStyles.cancelButton]}
                  onPress={() => setTailDetailsModalVisible(false)}
                >
                  <Text style={modalStyles.cancelText}>Close</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </GestureHandlerRootView>
      </Modal>

      {/* Return Job Modal */}
      <Modal
        visible={isReturnJobModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() =>
          !returnJobLoading && setReturnJobModalVisible(false)
        }
      >
        {/* Backdrop */}
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />
        <GestureHandlerRootView
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <View style={styles.modalContainerWide}>
            <View style={modalStyles.container}>
              {returnJobLoading ? (
                <LottieView
                  source={require("../../../assets/animations/progress-bar.json")}
                  autoPlay
                  loop
                  style={{ width: 150, height: 150, alignSelf: "center" }}
                />
              ) : (
                <>
                  <Text style={modalStyles.title}>
                    Are you sure you want to return this job?
                  </Text>
                  <View>
                    <PaperTextInput
                      ref={inputRef}
                      label="Add an explanation..."
                      value={returnJobComment}
                      onChangeText={setReturnJobComment}
                      mode="outlined"
                      multiline
                      numberOfLines={5}
                      style={[styles.textarea, { backgroundColor: "white" }]}
                      theme={{ colors: { outline: "#D1D5DB" } }}
                    />
                  </View>
                  <View style={[modalStyles.buttonRow, { marginTop: 20 }]}>
                    <TouchableOpacity
                      style={[modalStyles.button, modalStyles.cancelButton]}
                      onPress={() => setReturnJobModalVisible(false)}
                    >
                      <Text style={modalStyles.cancelText}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[modalStyles.button, modalStyles.deleteButton]}
                      disabled={!returnJobComment.trim()}
                      onPress={handleReturnJob}
                    >
                      <Text style={modalStyles.deleteText}>Return Job</Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </View>
        </GestureHandlerRootView>
      </Modal>

      {/* Complete Job Modal */}
      <Modal
        visible={isCompleteJobModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onShow={() => {
          // Fetch FINAL inspection checklist when modal opens
          (async () => {
            try {
              const response = await httpService.post(
                `/global-inspection-checklist`,
                {
                  inspection_type: "F", // Final inspection
                },
              );
              const items = response.results
                .flatMap((it: any) =>
                  (it.item_description || "").split(/\r?\n/),
                )
                .map((s: string) => s.trim())
                .filter((s: string) => s.length > 0);
              setGlobalInspectionChecklist(items);
            } catch {
              // keep UX smooth
            }
          })();
        }}
        onRequestClose={() =>
          !completeJobLoading && setCompleteJobModalVisible(false)
        }
      >
        {/* Backdrop */}
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />

        <GestureHandlerRootView
          style={{ flex: 1, justifyContent: "center", alignItems: "center" }}
        >
          <KeyboardAvoidingView
            behavior={Platform.select({ ios: "padding", android: undefined })}
            style={{ width: "92%", maxWidth: 520 }}
            keyboardVerticalOffset={Platform.select({ ios: 24, android: 0 })}
          >
            <View style={[modalStyles.sheet]}>
              {/* Header */}
              <View style={modalStyles.headerPad}>
                <Text style={modalStyles.title}>Complete Job</Text>
                <Text style={[modalStyles.subtitle, { marginTop: -8 }]}>
                  Completing a job will complete all services associated with
                  it.
                  {currentUser.isProjectManager
                    ? " You won't have access to the job after it is completed."
                    : ""}
                </Text>
              </View>

              {completeJobLoading ? (
                <LottieView
                  source={require("../../../assets/animations/progress-bar.json")}
                  autoPlay
                  loop
                  style={{ width: 150, height: 150, alignSelf: "center" }}
                />
              ) : (
                <>
                  {/* Scrollable content */}
                  <ScrollView
                    style={modalStyles.body}
                    contentContainerStyle={{ paddingBottom: 16 }}
                    bounces={false}
                    showsVerticalScrollIndicator
                    keyboardShouldPersistTaps="handled"
                  >
                    {/* Acknowledgment */}
                    <View style={modalStyles.sectionCard}>
                      <View style={modalStyles.sectionHeader}>
                        <Text style={modalStyles.sectionHeaderText}>
                          Acknowledgment
                        </Text>
                      </View>
                      <View style={modalStyles.sectionBody}>
                        <Text style={modalStyles.sectionBodyText}>
                          Final inspection completed and any discrepancies
                          reported immediately through LiveTakeoff.
                        </Text>
                      </View>
                    </View>

                    {/* Checklist (collapsible) */}
                    <View style={modalStyles.sectionCard}>
                      <TouchableOpacity
                        style={[
                          modalStyles.sectionHeader,
                          modalStyles.sectionHeaderRow,
                        ]}
                        activeOpacity={0.7}
                        onPress={() => setShowChecklist((v) => !v)}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: showChecklist }}
                      >
                        <Text style={modalStyles.sectionHeaderText}>
                          Review Checklist
                        </Text>
                        <Ionicons
                          name="chevron-down"
                          size={18}
                          color="#6B7280"
                          style={{
                            transform: [
                              { rotate: showChecklist ? "180deg" : "0deg" },
                            ],
                          }}
                        />
                      </TouchableOpacity>

                      {showChecklist && (
                        <View
                          style={[modalStyles.sectionBody, { paddingTop: 12 }]}
                        >
                          <ScrollView
                            style={modalStyles.checklistScroll}
                            contentContainerStyle={{ paddingRight: 4 }}
                            bounces={false}
                            showsVerticalScrollIndicator
                          >
                            {globalInspectionChecklist.length === 0 ? (
                              <Text style={modalStyles.muted}>
                                No items found.
                              </Text>
                            ) : (
                              globalInspectionChecklist.map((item, idx) => (
                                <View
                                  key={`${idx}-${item}`}
                                  style={modalStyles.bulletRow}
                                >
                                  <Text style={modalStyles.bulletText}>
                                    {item}
                                  </Text>
                                </View>
                              ))
                            )}
                          </ScrollView>
                        </View>
                      )}
                    </View>

                    {/* Performed By */}
                    <View style={modalStyles.sectionCard}>
                      <View style={modalStyles.sectionHeader}>
                        <Text style={modalStyles.sectionHeaderText}>
                          Inspection Performed By
                        </Text>
                      </View>
                      <View style={modalStyles.sectionBody}>
                        <Text style={modalStyles.smallLabel}>
                          Full name (required)
                        </Text>
                        <PaperTextInput
                          value={inspectionPerformedBy}
                          onChangeText={setInspectionPerformedBy}
                          placeholder="e.g., John Smith"
                          mode="outlined"
                          style={[
                            styles.textarea,
                            { minHeight: 44, marginBottom: 0 },
                          ]}
                          theme={{ colors: { outline: "#D1D5DB" } }}
                          autoComplete="name"
                          returnKeyType="done"
                        />
                      </View>
                    </View>

                    {/* Optional Comment */}
                    <View style={modalStyles.sectionCard}>
                      <View
                        style={[
                          modalStyles.sectionHeader,
                          modalStyles.sectionHeaderRow,
                        ]}
                      >
                        <Text style={modalStyles.sectionHeaderText}>
                          Report Any Issues (Optional)
                        </Text>
                        <Text style={modalStyles.hint}>
                          Add notes if needed
                        </Text>
                      </View>
                      <View style={modalStyles.sectionBody}>
                        <PaperTextInput
                          label="Add an explanation..."
                          value={inspectionComment}
                          onChangeText={setInspectionComment}
                          mode="outlined"
                          multiline
                          numberOfLines={4}
                          style={[
                            styles.textarea,
                            { backgroundColor: "white" },
                          ]}
                          theme={{ colors: { outline: "#D1D5DB" } }}
                          returnKeyType="done"
                        />
                      </View>
                    </View>

                    {/* Divider */}
                    <View style={cjStyles.divider} />

                    {/* Time Spent */}
                    <Text
                      style={[modalStyles.sectionTitle, { marginBottom: 12 }]}
                    >
                      Time Spent
                    </Text>
                    <View style={cjStyles.gridTwo}>
                      <View style={cjStyles.rowCenter}>
                        <PaperTextInput
                          value={hoursWorked.toString()}
                          onChangeText={handleSetHoursWorked}
                          style={cjStyles.input}
                          maxLength={2}
                          keyboardType="number-pad"
                        />
                        <Text style={cjStyles.inlineLabel}>hours</Text>
                      </View>
                      <View style={cjStyles.rowCenter}>
                        <PaperTextInput
                          value={minutesWorked.toString()}
                          onChangeText={handleSetMinutesWorked}
                          style={cjStyles.input}
                          maxLength={2}
                          keyboardType="number-pad"
                        />
                        <Text style={cjStyles.inlineLabel}>minutes</Text>
                      </View>
                    </View>

                    <View style={cjStyles.divider} />

                    {/* People count */}
                    <Text
                      style={[modalStyles.sectionTitle, { marginBottom: 10 }]}
                    >
                      How many people worked on this job?
                    </Text>
                    <View style={cjStyles.centerField}>
                      <PaperTextInput
                        value={numberOfPeople.toString()}
                        onChangeText={handleSetNumberOfPeople}
                        style={cjStyles.input}
                        maxLength={2}
                        keyboardType="number-pad"
                      />
                    </View>

                    <View style={cjStyles.divider} />

                    {photosCount === 0 && (
                      <Text style={cjStyles.warningText}>
                        There are no closeout photos for this job.
                      </Text>
                    )}
                  </ScrollView>

                  {/* Fixed stacked footer (matches Initial Inspection) */}
                  <View style={modalStyles.footerStack}>
                    <TouchableOpacity
                      style={[modalStyles.stackButton, modalStyles.stackCancel]}
                      onPress={() => setCompleteJobModalVisible(false)}
                    >
                      <Text style={modalStyles.stackCancelText}>Cancel</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        modalStyles.stackButton,
                        modalStyles.stackPrimary,
                      ]}
                      onPress={handleCompleteNothingToReport}
                    >
                      <Text style={modalStyles.stackPrimaryText}>
                        Nothing to Report
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[modalStyles.stackButton, modalStyles.stackDanger]}
                      onPress={handleReportConcern}
                    >
                      <Text style={modalStyles.stackDangerText}>
                        Report Concern or Incident
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </KeyboardAvoidingView>
        </GestureHandlerRootView>
      </Modal>

      {/* Initial Inspection Job Modal */}
      <Modal
        visible={isInitialInspectionModalVisible}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() =>
          !startJobLoading && setInitialInspectionModalVisible(false)
        }
      >
        {/* Backdrop */}
        <View
          style={[
            StyleSheet.absoluteFillObject,
            { backgroundColor: "rgba(0,0,0,0.5)" },
          ]}
        />
        <GestureHandlerRootView
          style={{
            flex: 1,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <KeyboardAvoidingView
            behavior={Platform.select({ ios: "padding", android: undefined })}
            style={{ width: "92%", maxWidth: 520 }}
            keyboardVerticalOffset={Platform.select({ ios: 24, android: 0 })}
          >
            <View style={[modalStyles.sheet]}>
              <View style={modalStyles.headerPad}>
                <Text style={modalStyles.title}>
                  Initial Inspection / Walkthrough
                </Text>
              </View>

              {/* Scrollable content */}
              <ScrollView
                style={modalStyles.body}
                contentContainerStyle={{ paddingBottom: 16 }}
                bounces={false}
                showsVerticalScrollIndicator
              >
                {/* Acknowledgment */}
                <View style={modalStyles.sectionCard}>
                  <View style={modalStyles.sectionHeader}>
                    <Text style={modalStyles.sectionHeaderText}>
                      Acknowledgment
                    </Text>
                  </View>
                  <View style={modalStyles.sectionBody}>
                    <Text style={modalStyles.sectionBodyText}>
                      Initial inspection completed and all pre-existing issues
                      documented in LiveTakeoff with photos and notes (if any).
                    </Text>
                  </View>
                </View>

                {/* Checklist (collapsible) */}
                <View style={modalStyles.sectionCard}>
                  <TouchableOpacity
                    style={[
                      modalStyles.sectionHeader,
                      modalStyles.sectionHeaderRow,
                    ]}
                    activeOpacity={0.7}
                    onPress={() => setShowChecklist((v) => !v)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showChecklist }}
                  >
                    <Text style={modalStyles.sectionHeaderText}>
                      Review Checklist
                    </Text>
                    <Ionicons
                      name="chevron-down"
                      size={18}
                      color="#6B7280"
                      style={{
                        transform: [
                          { rotate: showChecklist ? "180deg" : "0deg" },
                        ],
                      }}
                    />
                  </TouchableOpacity>

                  {showChecklist && (
                    <View style={[modalStyles.sectionBody, { paddingTop: 12 }]}>
                      <ScrollView
                        style={modalStyles.checklistScroll}
                        contentContainerStyle={{ paddingRight: 4 }}
                        bounces={false}
                        showsVerticalScrollIndicator
                      >
                        {globalInspectionChecklist.length === 0 ? (
                          <Text style={modalStyles.muted}>No items found.</Text>
                        ) : (
                          globalInspectionChecklist.map((item, idx) => (
                            <View
                              key={`${idx}-${item}`}
                              style={modalStyles.bulletRow}
                            >
                              <Text style={modalStyles.bulletText}>{item}</Text>
                            </View>
                          ))
                        )}
                      </ScrollView>
                    </View>
                  )}
                </View>

                {/* Performed By */}
                <View style={modalStyles.sectionCard}>
                  <View style={modalStyles.sectionHeader}>
                    <Text style={modalStyles.sectionHeaderText}>
                      Inspection Performed By
                    </Text>
                  </View>
                  <View style={modalStyles.sectionBody}>
                    <Text style={modalStyles.smallLabel}>
                      Full name (required)
                    </Text>
                    <PaperTextInput
                      value={inspectionPerformedBy}
                      onChangeText={setInspectionPerformedBy}
                      placeholder="e.g., John Smith"
                      mode="outlined"
                      style={[
                        styles.textarea,
                        { minHeight: 44, marginBottom: 0 },
                      ]}
                      theme={{ colors: { outline: "#D1D5DB" } }}
                      autoComplete="name"
                      returnKeyType="done"
                    />
                  </View>
                </View>

                {/* Optional Comment */}
                <View style={modalStyles.sectionCard}>
                  <View
                    style={[
                      modalStyles.sectionHeader,
                      modalStyles.sectionHeaderRow,
                    ]}
                  >
                    <Text style={modalStyles.sectionHeaderText}>
                      Report Any Issues (Optional)
                    </Text>
                    <Text style={modalStyles.hint}>Add notes if needed</Text>
                  </View>
                  <View style={modalStyles.sectionBody}>
                    <PaperTextInput
                      label="Add an explanation..."
                      value={inspectionComment}
                      onChangeText={setInspectionComment}
                      mode="outlined"
                      multiline
                      numberOfLines={4}
                      style={[styles.textarea, { backgroundColor: "white" }]}
                      theme={{ colors: { outline: "#D1D5DB" } }}
                      returnKeyType="done"
                    />
                  </View>
                </View>
              </ScrollView>

              {/* Fixed footer buttons (always visible) */}
              <View style={modalStyles.footerStack}>
                <TouchableOpacity
                  style={[modalStyles.stackButton, modalStyles.stackCancel]}
                  onPress={() => setInitialInspectionModalVisible(false)}
                >
                  <Text style={modalStyles.stackCancelText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[modalStyles.stackButton, modalStyles.stackPrimary]}
                  onPress={handleNothingToReport}
                >
                  <Text style={modalStyles.stackPrimaryText}>
                    Nothing to Report
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[modalStyles.stackButton, modalStyles.stackDanger]}
                  onPress={handlePreExistingConditionToReport}
                >
                  <Text style={modalStyles.stackDangerText}>
                    Report Pre-existing Condition
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </GestureHandlerRootView>
      </Modal>
    </SafeAreaView>
  );
}
const getTagStyle = (color: string) => {
  const colorStyles = {
    red: { borderColor: "#ef4444", color: "#ef4444" },
    orange: { borderColor: "#f97316", color: "#f97316" },
    amber: { borderColor: "#f59e0b", color: "#f59e0b" },
    indigo: { borderColor: "#6366f1", color: "#6366f1" },
    violet: { borderColor: "#8b5cf6", color: "#8b5cf6" },
    fuchsia: { borderColor: "#d946ef", color: "#d946ef" },
    pink: { borderColor: "#ec4899", color: "#ec4899" },
    slate: { borderColor: "#64748b", color: "#64748b" },
    lime: { borderColor: "#84cc16", color: "#84cc16" },
    emerald: { borderColor: "#10b981", color: "#10b981" },
    cyan: { borderColor: "#06b6d4", color: "#06b6d4" },
    blue: { borderColor: "#3b82f6", color: "#3b82f6" },
  };
  return colorStyles[color] || { borderColor: "#ccc", color: "#fff" };
};

const styles = StyleSheet.create({
  safe: {
    flex: 1,
  },
  actionsCol: {
    marginLeft: 12,
    alignItems: "flex-end",
  },
  actionBtn: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#D1D5DB",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  actionText: {
    color: "#2563EB",
    fontWeight: "600",
    fontSize: 13,
  },
  statusPill: {
    color: "#fff",
    fontSize: isTablet ? 16 : 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 6,
    alignSelf: "flex-start",
    overflow: "hidden",
    top: 2,
    right: isTablet ? 0 : 6,
  },
  container: {
    paddingTop: 16,
    paddingHorizontal: isTablet ? 8 : 0,
    paddingBottom: 40,
  },
  tagContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-start",
    gap: 8,
    marginBottom: 4,
    marginLeft: 6,
  },
  buttonText: {
    fontSize: 14,
    fontWeight: "500",
  },
  tag: {
    borderWidth: 1,
    borderRadius: 6,
    paddingVertical: 6,
    paddingHorizontal: 8,
    marginRight: 4,
    marginBottom: 4,
  },
  tagText: {
    fontSize: 14,
  },
  loading: {
    marginTop: 100,
    textAlign: "center",
    fontSize: 16,
    color: "#6B7280",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  backButton: {
    borderRadius: 9999,
    borderColor: "#D1D5DB",
    borderWidth: 1,
    backgroundColor: "#fff",
    padding: 8,
    marginRight: 10,
  },
  jobTitleContainer: {
    flex: 1,
  },
  tailNumber: {
    fontSize: 18,
    fontWeight: "600",
    color: "#ef4444", // Tailwind's red-500
  },
  customerName: {
    fontSize: 16,
    color: "#6B7280",
  },
  statusBadge: {
    backgroundColor: "#F3F4F6",
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
  },
  statusText: {
    fontSize: 14,
    color: "#6B7280",
    fontWeight: "500",
  },
  cardHeader: {
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: "#F3F4F6", // gray-100
  },
  cardHeaderText: {
    fontSize: 16,
    fontWeight: "500",
    color: "#111827", // gray-900
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timestamp: {
    color: "#6B7280", // gray-500
  },
  linkButton: {
    borderRadius: 8,
  },
  linkText: {
    color: "#0284C7", // sky-600
    fontWeight: "600",
  },
  serviceName: {
    color: "#111827", // gray-900
    fontWeight: "600",
    marginTop: 8,
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#D1D5DB", // gray-100
  },
  card: {
    backgroundColor: "#fff",
    padding: 16,
    borderRadius: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },

  cardTitle: {
    fontSize: 16,
    fontWeight: "500",
    color: "#111827",
  },
  cardAction: {
    fontSize: 14,
    color: "#3B82F6",
    fontWeight: "500",
  },
  infoContainer: {
    borderRadius: 12,
    backgroundColor: "#fff",
    borderColor: "#E5E7EB",
    borderWidth: 1,
    padding: 16,
    margin: 16,
  },
  row: {
    flexDirection: "row",
    marginBottom: 12,
    flexWrap: "wrap",
  },
  label: {
    width: 100,
    fontWeight: "600",
    fontSize: 14,
    color: "#374151", // Tailwind gray-700
  },
  value: {
    flex: 1,
    fontSize: 14,
    color: "#4B5563", // Tailwind gray-600
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#fff", // or 'rgba(255,255,255,0.9)' for overlay effect
  },
  modalContainer: {
    backgroundColor: "white",
    borderRadius: 12,
    padding: 20,
  },
  modalContainerWide: {
    backgroundColor: "white",
    borderRadius: 12,
    padding: 20,
    width: "92%", // NEW
    maxWidth: 520, // NEW
  },
  textarea: {
    marginBottom: 20,
    width: "100%",
    minHeight: 100,
  },
  modalActions: {
    flexDirection: "row",
    justifyContent: "flex-end",
  },
  cancelButton: {
    marginRight: 16,
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  cancelText: {
    color: "#6B7280",
    fontSize: 14,
  },
  postButton: {
    backgroundColor: "#3B82F6",
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
  },
  postText: {
    color: "white",
    fontSize: 14,
    fontWeight: "600",
  },
  imageContainer: {
    flexDirection: "row",
    gap: 12,
    paddingVertical: 12,
  },
  imageWrapper: {
    position: "relative",
  },
  image: {
    width: 100,
    height: 100,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D1D5DB",
  },
  removeButton: {
    position: "absolute",
    top: -8,
    right: -8,
    backgroundColor: "#ef4444",
    borderRadius: 9999,
    zIndex: 1,
  },
  outlinedButton: {
    width: "100%",
    borderRadius: 12,
  },
  buttonLabel: {
    fontSize: 14,
    color: "#6B7280",
  },
  fullWidthContainer: {
    width: "100%",
    flexDirection: "row",
    justifyContent: "center",
    paddingHorizontal: 6,
    marginTop: 2,
  },
  cancelLabel: {
    color: "#EF4444", // Tailwind red-500
    fontSize: 15,
    fontWeight: "500",
  },
  secondaryButton: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    color: "#111827",
    borderColor: "#D1D5DB",
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
  },
  primaryButton: {
    backgroundColor: "#ef4444",
    borderWidth: 1,
    fontWeight: "600",
    fontSize: 15,
    borderColor: "#ef4444",
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    color: "#fff",
  },
  confirmLabel: {
    color: "#111827", // Tailwind gray-900 (black-ish)
    fontWeight: "500",
    fontSize: 14,
  },
  boutlinedButton: {
    backgroundColor: "#fff",
    borderColor: "#D1D5DB", // Tailwind gray-300
    borderWidth: 1,
    flex: 1,
    borderRadius: 8,
  },

  // give each row a subtle container edge so it reads as a "card"
  itemContainer: {
    paddingHorizontal: 6,
    paddingVertical: 16,
    backgroundColor: "#FFFFFF",
  },

  // spacer + a faint divider line centered with side margins
  separatorContainer: {
    height: 12,
    backgroundColor: "transparent",
    justifyContent: "center",
  },
  separatorLine: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: "#E5E7EB", // gray-200
    marginHorizontal: 12,
    borderRadius: 999,
  },

  // (optional) extra bottom padding so last item breathes
  listContent: {
    paddingBottom: 12,
  },
});

const flightStyles = StyleSheet.create({
  card: {
    backgroundColor: "#FFFFFF",
    padding: 16,
    borderRadius: 10,
    marginBottom: 6,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  detailsGridTablet: {
    flexDirection: "row",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  title: {
    fontSize: 16,
    fontWeight: "600",
    color: "#111827",
    letterSpacing: 0.4,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    color: "#6B7280",
  },
  countPill: {
    minWidth: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "#F3F4F6",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  countText: {
    color: "#374151",
    fontWeight: "600",
    fontSize: 13,
  },
  flightCard: {
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
    backgroundColor: "#FFFFFF",
  },
  topRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  routeLabel: {
    fontSize: 13,
    color: "#6B7280",
    fontWeight: "500",
  },
  statusPill: {
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 5,
    paddingHorizontal: 9,
  },
  statusText: {
    fontSize: 12,
    fontWeight: "700",
    textTransform: "uppercase",
  },
  routeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 16,
  },
  airportCode: {
    fontSize: 20,
    fontWeight: "600",
    color: "#111827",
    minWidth: 52,
    textAlign: "center",
  },
  progressWrap: {
    flex: 1,
  },
  progressTrack: {
    height: 8,
    borderRadius: 999,
    backgroundColor: "#E5E7EB",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 999,
    backgroundColor: "#10B981",
  },
  progressText: {
    marginTop: 5,
    fontSize: 11,
    color: "#6B7280",
    textAlign: "center",
  },
  detailsGrid: {
    gap: 10,
  },
  detailBox: {
    flex: 1,
    borderRadius: 10,
    backgroundColor: "#F9FAFB",
    borderWidth: 1,
    borderColor: "#F3F4F6",
    padding: 12,
  },
  arrivalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: "600",
    color: "#111827",
    textTransform: "uppercase",
    marginBottom: 4,
  },
  cityText: {
    fontSize: 14,
    color: "#374151",
  },
  timezoneText: {
    fontSize: 12,
    color: "#9CA3AF",
    marginTop: 2,
  },
  timeRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 12,
  },
  timeCol: {
    flex: 1,
  },
  timeLabel: {
    fontSize: 12,
    color: "#6B7280",
    marginBottom: 3,
  },
  timeValue: {
    fontSize: 13,
    fontWeight: "600",
    color: "#111827",
  },
  delayPill: {
    backgroundColor: "#FCA5A5",
    borderRadius: 7,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  delayText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
});

const modalStyles = StyleSheet.create({
  container: {
    backgroundColor: "white",
    borderRadius: 12,
    padding: 30,
  },
  sheet: {
    backgroundColor: "white",
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12, // room for footer shadow/spacing
    maxHeight: Math.min(Dimensions.get("window").height * 0.85, 720),
    // 85% of screen height, capped for large phones/tablets
  },
  headerPad: {
    paddingBottom: 8,
  },
  body: {
    flexGrow: 0,
    // ScrollView gets bounded by sheet maxHeight; content scrolls if too tall
  },
  title: {
    fontSize: 20,
    fontWeight: "500",
    textAlign: "center",
    color: "#111827",
    marginBottom: 20,
  },
  subtitle: {
    fontSize: 16,
    textAlign: "center",
    color: "#6B7280", // Tailwind's gray-500
    marginTop: -24,
    marginBottom: 32,
  },
  buttonRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 10,
  },
  button: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: "center",
  },
  cancelButton: {
    backgroundColor: "#E5E7EB",
  },
  deleteButton: {
    backgroundColor: "#EF4444",
  },
  cancelText: {
    color: "#111827",
    fontWeight: "600",
  },
  deleteText: {
    color: "white",
    fontWeight: "600",
  },
  sectionCard: {
    backgroundColor: "#fff",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    marginBottom: 16,
    overflow: "hidden",
  },
  sectionHeader: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionHeaderText: {
    fontSize: 12,
    fontWeight: "700",
    color: "#374151",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  sectionBody: {
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  sectionBodyText: {
    fontSize: 14,
    color: "#374151",
    lineHeight: 20,
  },
  checklistScroll: {
    maxHeight: 224, // ~ max-h-56
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 8,
  },
  bulletDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#6B7280",
    marginTop: 7,
    marginRight: 8,
  },
  bulletText: {
    color: "#374151",
    fontSize: 14,
    lineHeight: 20,
    flex: 1,
  },
  smallLabel: {
    fontSize: 12,
    color: "#4B5563",
    fontWeight: "600",
    marginBottom: 8,
  },
  hint: {
    fontSize: 11,
    color: "#9CA3AF",
  },

  // stacked footer buttons
  footerStack: {
    marginTop: 10,
    gap: 10,
  },
  stackButton: {
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  stackCancel: {
    backgroundColor: "#E5E7EB",
  },
  stackCancelText: {
    color: "#111827",
    fontWeight: "600",
  },
  stackPrimary: {
    backgroundColor: "#EF4444",
  },
  stackPrimaryText: {
    color: "#fff",
    fontWeight: "600",
  },
  stackDanger: {
    backgroundColor: "#B91C1C",
  },
  stackDangerText: {
    color: "#fff",
    fontWeight: "600",
  },
  muted: {
    fontSize: 13,
    color: "#6B7280",
  },
});

const cjStyles = StyleSheet.create({
  title: {
    fontWeight: "500",
    fontSize: 20, // ~ text-xl
    color: "#6B7280",
    textAlign: "center",
  },
  gridTwo: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 16, // RN supports gap on modern versions; otherwise use margins
    marginTop: 12,
  },
  rowCenter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  input: {
    width: 60, // Tailwind w-14 -> 56px
    borderWidth: 1,
    borderColor: "#D1D5DB", // gray-300
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14, // sm
    backgroundColor: "#FFFFFF",
  },
  inlineLabel: {
    marginTop: 6, // matches the small vertical offset from web
    alignSelf: "center",
    color: "#374151",
    fontSize: 14,
  },
  divider: {
    borderTopWidth: 1,
    borderColor: "#E5E7EB", // gray-200
    marginVertical: 16,
  },
  centerField: {
    marginTop: 12,
    alignItems: "center",
  },
  warningText: {
    fontSize: 18, // text-lg
    color: "#EF4444", // red-500
    paddingVertical: 8,
    fontWeight: "500",
    textAlign: "center",
  },
});
