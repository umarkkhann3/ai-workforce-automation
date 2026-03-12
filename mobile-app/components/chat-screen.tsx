import axios from 'axios';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

const API_BASE_URL = 'http://192.168.0.35:3000';
const USER_ID = 'demoUser1';

type Message = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
};

export function ChatScreen() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [stepLoading, setStepLoading] = useState('');
  const [showCamera, setShowCamera] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const [showLeaveForm, setShowLeaveForm] = useState(false);
  const [leaveType, setLeaveType] = useState('Casual');
  const [leaveStart, setLeaveStart] = useState('');
  const [leaveEnd, setLeaveEnd] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveSubmitting, setLeaveSubmitting] = useState(false);
  const [leaveStatusMap, setLeaveStatusMap] = useState<Record<number, string>>({});
  const [showHalfDayConfirm, setShowHalfDayConfirm] = useState(false);
  const [showEarlyLeaveConfirm, setShowEarlyLeaveConfirm] = useState(false);
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  const listRef = useRef<FlatList>(null);
  const cameraRef = useRef<CameraView>(null);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => setKeyboardHeight(e.endCoordinates.height)
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setKeyboardHeight(0)
    );
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  function checkLeaveStatus() {
    axios
      .get(`${API_BASE_URL}/api/leave/user/${USER_ID}`)
      .then((res) => {
        const leaveList: { id: number; type: string; startDate: string; endDate: string; status: string }[] = res.data;

        setLeaveStatusMap((prev) => {
          const hasPrev = Object.keys(prev).length > 0;

          if (hasPrev) {
            for (const leave of leaveList) {
              const previousStatus = prev[leave.id];
              if (previousStatus && previousStatus !== leave.status) {
                if (leave.status === 'approved') {
                  const msg: Message = {
                    id: Date.now().toString() + Math.random(),
                    role: 'assistant',
                    text: `Your leave from ${leave.startDate} to ${leave.endDate} has been approved.`,
                  };
                  setMessages((p) => [...p, msg]);
                  setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 200);
                } else if (leave.status === 'rejected') {
                  const msg: Message = {
                    id: Date.now().toString() + Math.random(),
                    role: 'assistant',
                    text: `Your leave from ${leave.startDate} to ${leave.endDate} has been rejected.`,
                  };
                  setMessages((p) => [...p, msg]);
                  setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 200);
                }
              }
            }
          }

          const newMap: Record<number, string> = {};
          leaveList.forEach((l) => (newMap[l.id] = l.status));
          return newMap;
        });
      })
      .catch((err) => console.log('Leave poll error:', err));
  }

  useEffect(() => {
    checkLeaveStatus();
    const interval = setInterval(() => {
      checkLeaveStatus();
    }, 7000);
    return () => clearInterval(interval);
  }, []);

  function scrollToEnd() {
    setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 100);
  }

  function appendMessage(text: string, role: 'user' | 'bot') {
    const msg: Message = {
      id: Date.now().toString() + Math.random(),
      role: role === 'bot' ? 'assistant' : 'user',
      text,
    };
    setMessages((prev) => [...prev, msg]);
    scrollToEnd();
  }

  async function triggerLocationWorkflow() {
    setStepLoading('Verifying your location...');
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        appendMessage('Location permission is required to mark attendance.', 'bot');
        return;
      }

      const location = await Location.getCurrentPositionAsync({});
      const { latitude, longitude } = location.coords;

      const locRes = await axios.post(`${API_BASE_URL}/api/attendance/verify-location`, {
        userId: USER_ID,
        latitude,
        longitude,
      });

      const locData = locRes.data;
      appendMessage(locData.message, 'bot');

      if (locData.action === 'REQUEST_FACE') {
        await triggerFaceWorkflow();
      }
    } catch {
      appendMessage('Error verifying location. Please try again.', 'bot');
    } finally {
      setStepLoading('');
    }
  }

  async function triggerFaceWorkflow() {
    setStepLoading('Starting face verification...');
    try {
      if (!cameraPermission?.granted) {
        const perm = await requestCameraPermission();
        if (!perm.granted) {
          appendMessage('Camera permission is required for face verification.', 'bot');
          return;
        }
      }
      setShowCamera(true);
    } catch {
      appendMessage('Error opening camera. Please try again.', 'bot');
    }
  }

  async function captureSelfie() {
    if (!cameraRef.current) return;
    setStepLoading('Processing face...');
    try {
      const photo = await cameraRef.current.takePictureAsync({ base64: true, quality: 0.5 });
      setShowCamera(false);

      if (!photo?.base64) {
        appendMessage('Failed to capture photo. Please try again.', 'bot');
        setStepLoading('');
        return;
      }

      const base64Image = photo.base64;

      setStepLoading('Verifying face...');
      const faceRes = await axios.post(`${API_BASE_URL}/api/attendance/verify-face`, {
        userId: USER_ID,
        image: base64Image,
      });

      if (faceRes.data.status === 'not_registered') {
        appendMessage('Face not registered yet. Registering now...', 'bot');
        setStepLoading('Registering your face...');

        const regRes = await axios.post(`${API_BASE_URL}/api/face/register`, {
          userId: USER_ID,
          image: base64Image,
        });

        if (regRes.data.status === 'registered') {
          appendMessage('Face registered successfully. Verifying attendance...', 'bot');
          setStepLoading('Verifying face...');

          const retryRes = await axios.post(`${API_BASE_URL}/api/attendance/verify-face`, {
            userId: USER_ID,
            image: base64Image,
          });
          appendMessage(retryRes.data.message, 'bot');
        } else {
          appendMessage(regRes.data.message ?? 'Face registration failed. Please try again.', 'bot');
        }
        return;
      }

      appendMessage(faceRes.data.message, 'bot');
    } catch {
      setShowCamera(false);
      appendMessage('Error during face verification. Please try again.', 'bot');
    } finally {
      setStepLoading('');
    }
  }

  function cancelCamera() {
    setShowCamera(false);
    setStepLoading('');
    appendMessage('Face verification cancelled.', 'bot');
  }

  function triggerLeaveWorkflow() {
    const today = new Date().toISOString().slice(0, 10);
    setLeaveType('Casual');
    setLeaveStart(today);
    setLeaveEnd(today);
    setLeaveReason('');
    setShowLeaveForm(true);
  }

  async function submitLeave() {
    if (!leaveStart || !leaveEnd) {
      appendMessage('Please fill in both start and end dates.', 'bot');
      return;
    }
    setLeaveSubmitting(true);
    try {
      const res = await axios.post(`${API_BASE_URL}/api/leave/request`, {
        userId: USER_ID,
        type: leaveType,
        startDate: leaveStart,
        endDate: leaveEnd,
        reason: leaveReason,
      });
      const lv = res.data;
      setLeaveStatusMap((prev) => ({ ...prev, [lv.id]: lv.status }));
      appendMessage(
        `Leave request submitted!\nType: ${lv.type}\nFrom: ${lv.startDate}\nTo: ${lv.endDate}\nDays: ${lv.days}\nStatus: ${lv.status}`,
        'bot'
      );
    } catch {
      appendMessage('Failed to submit leave request. Please try again.', 'bot');
    } finally {
      setLeaveSubmitting(false);
      setShowLeaveForm(false);
    }
  }

  function cancelLeave() {
    setShowLeaveForm(false);
    appendMessage('Leave request cancelled.', 'bot');
  }

  function triggerHalfDayConfirmation() {
    setShowHalfDayConfirm(true);
  }

  function confirmHalfDay() {
    setShowHalfDayConfirm(false);
    setStepLoading('Marking half day...');
    axios
      .post(`${API_BASE_URL}/api/attendance/mark-half-day`, { userId: USER_ID })
      .then((res) => appendMessage(res.data.message ?? 'Half day marked.', 'bot'))
      .catch(() => appendMessage('Failed to mark half day. Please try again.', 'bot'))
      .finally(() => setStepLoading(''));
  }

  function cancelHalfDay() {
    setShowHalfDayConfirm(false);
    appendMessage('Half day request cancelled.', 'bot');
  }

  function triggerEarlyLeaveConfirmation() {
    setShowEarlyLeaveConfirm(true);
  }

  function confirmEarlyLeave() {
    setShowEarlyLeaveConfirm(false);
    setStepLoading('Recording early leave...');
    axios
      .post(`${API_BASE_URL}/api/attendance/early-leave`, { userId: USER_ID })
      .then((res) => appendMessage(res.data.message ?? 'Early leave recorded.', 'bot'))
      .catch(() => appendMessage('Failed to record early leave. Please try again.', 'bot'))
      .finally(() => setStepLoading(''));
  }

  function cancelEarlyLeave() {
    setShowEarlyLeaveConfirm(false);
    appendMessage('Early leave request cancelled.', 'bot');
  }

  function handleChatAction(action: string | null) {
    if (!action) return;
    switch (action) {
      case 'REQUEST_LOCATION':
        triggerLocationWorkflow();
        break;
      case 'REQUEST_LEAVE_DETAILS':
        triggerLeaveWorkflow();
        break;
      case 'REQUEST_HALF_DAY_CONFIRMATION':
        triggerHalfDayConfirmation();
        break;
      case 'REQUEST_EARLY_LEAVE_CONFIRMATION':
        triggerEarlyLeaveConfirmation();
        break;
      default:
        break;
    }
  }

  function sendMessage() {
    const text = input.trim();
    if (!text || loading || stepLoading) return;

    setInput('');
    appendMessage(text, 'user');
    setLoading(true);

    axios
      .post(`${API_BASE_URL}/api/chat`, {
        message: text,
        userId: USER_ID,
      })
      .then((response) => {
        const botResponse = response.data;
        appendMessage(botResponse.reply ?? 'No response.', 'bot');
        setLoading(false);
        handleChatAction(botResponse.action ?? null);
      })
      .catch(() => {
        setLoading(false);
        appendMessage('Could not reach the assistant. Check the server and try again.', 'bot');
      });
  }

  function renderItem({ item }: { item: Message }) {
    return (
      <View style={[styles.bubbleWrap, item.role === 'user' ? styles.bubbleWrapUser : null]}>
        <View style={[styles.bubble, item.role === 'user' ? styles.bubbleUser : styles.bubbleAssistant]}>
          <Text style={[styles.bubbleText, item.role === 'user' ? styles.bubbleTextUser : null]}>
            {item.text}
          </Text>
        </View>
      </View>
    );
  }

  const isBusy = loading || !!stepLoading;

  const listFooter =
    loading ? (
      <View style={[styles.bubbleWrap, styles.bubbleWrapAssistant]}>
        <View style={[styles.bubble, styles.bubbleAssistant, styles.loadingBubble]}>
          <ActivityIndicator size="small" color="#666" />
          <Text style={styles.loadingText}>Thinking...</Text>
        </View>
      </View>
    ) : stepLoading ? (
      <View style={[styles.bubbleWrap, styles.bubbleWrapAssistant]}>
        <View style={[styles.bubble, styles.bubbleAssistant, styles.loadingBubble]}>
          <ActivityIndicator size="small" color="#666" />
          <Text style={styles.loadingText}>{stepLoading}</Text>
        </View>
      </View>
    ) : null;

  if (showCamera) {
    return (
      <View style={styles.cameraContainer}>
        <CameraView ref={cameraRef} style={styles.camera} facing="front" />
        <View style={styles.cameraOverlay}>
          <Text style={styles.cameraHint}>Position your face in the frame</Text>
          <View style={styles.cameraButtons}>
            <TouchableOpacity style={styles.captureBtn} onPress={captureSelfie}>
              <Text style={styles.captureBtnText}>Capture</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.cancelBtn} onPress={cancelCamera}>
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  const leaveTypes = ['Casual', 'Sick', 'Paid', 'Unpaid'];

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'padding'}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 80 : 0}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <View style={{ flex: 1 }}>
          <View style={[styles.container, styles.chatWrap]}>
            <FlatList
              ref={listRef}
              data={messages}
              keyExtractor={(item) => item.id}
              renderItem={renderItem}
              ListFooterComponent={listFooter}
              contentContainerStyle={[styles.listContent, { paddingBottom: 80 }]}
              onContentSizeChange={scrollToEnd}
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            />
            <View style={[styles.inputRow, { marginBottom: keyboardHeight }]}>
              <TextInput
                style={styles.input}
                placeholder="Message..."
                placeholderTextColor="#999"
                value={input}
                onChangeText={setInput}
                onSubmitEditing={sendMessage}
                returnKeyType="send"
                multiline
                maxLength={2000}
                editable={!isBusy}
              />
              <TouchableOpacity
                style={[styles.sendBtn, (!input.trim() || isBusy) && styles.sendBtnDisabled]}
                onPress={sendMessage}
                disabled={!input.trim() || isBusy}
              >
                <Text style={styles.sendBtnText}>Send</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </TouchableWithoutFeedback>
      <Modal visible={showLeaveForm} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.leaveForm}>
            <Text style={styles.leaveFormTitle}>Apply for Leave</Text>

            <Text style={styles.leaveLabel}>Leave Type</Text>
            <View style={styles.typeRow}>
              {leaveTypes.map((t) => (
                <TouchableOpacity
                  key={t}
                  style={[styles.typeChip, leaveType === t && styles.typeChipActive]}
                  onPress={() => setLeaveType(t)}
                >
                  <Text style={[styles.typeChipText, leaveType === t && styles.typeChipTextActive]}>
                    {t}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={styles.leaveLabel}>Start Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.leaveInput}
              value={leaveStart}
              onChangeText={setLeaveStart}
              placeholder="2026-03-05"
              placeholderTextColor="#aaa"
            />

            <Text style={styles.leaveLabel}>End Date (YYYY-MM-DD)</Text>
            <TextInput
              style={styles.leaveInput}
              value={leaveEnd}
              onChangeText={setLeaveEnd}
              placeholder="2026-03-07"
              placeholderTextColor="#aaa"
            />

            <Text style={styles.leaveLabel}>Reason (optional)</Text>
            <TextInput
              style={[styles.leaveInput, { height: 60 }]}
              value={leaveReason}
              onChangeText={setLeaveReason}
              placeholder="Enter reason..."
              placeholderTextColor="#aaa"
              multiline
            />

            <View style={styles.leaveActions}>
              <TouchableOpacity
                style={styles.leaveSubmitBtn}
                onPress={submitLeave}
                disabled={leaveSubmitting}
              >
                <Text style={styles.leaveSubmitText}>
                  {leaveSubmitting ? 'Submitting...' : 'Submit'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.leaveCancelBtn} onPress={cancelLeave}>
                <Text style={styles.leaveCancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={showHalfDayConfirm} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.confirmBox}>
            <Text style={styles.confirmTitle}>Half Day</Text>
            <Text style={styles.confirmMessage}>Are you sure you want to mark today as half day?</Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity style={styles.confirmBtn} onPress={confirmHalfDay}>
                <Text style={styles.confirmBtnText}>Yes, mark half day</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.cancelConfirmBtn} onPress={cancelHalfDay}>
                <Text style={styles.cancelConfirmText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={showEarlyLeaveConfirm} transparent animationType="fade">
        <View style={styles.modalOverlay}>
          <View style={styles.confirmBox}>
            <Text style={styles.confirmTitle}>Early Leave</Text>
            <Text style={styles.confirmMessage}>Are you sure you want to apply for early leave today?</Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity style={styles.confirmBtn} onPress={confirmEarlyLeave}>
                <Text style={styles.confirmBtnText}>Yes, record early leave</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.cancelConfirmBtn} onPress={cancelEarlyLeave}>
                <Text style={styles.cancelConfirmText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#e5ddd5',
  },
  chatWrap: {
    flex: 1,
  },
  list: {
    flex: 1,
  },
  listContent: {
    padding: 12,
    paddingBottom: 16,
  },
  bubbleWrap: {
    marginBottom: 8,
    alignItems: 'flex-start',
  },
  bubbleWrapUser: {
    alignItems: 'flex-end',
  },
  bubbleWrapAssistant: {
    alignItems: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  bubbleUser: {
    backgroundColor: '#0084ff',
    borderTopRightRadius: 4,
  },
  bubbleAssistant: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  loadingBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bubbleText: {
    fontSize: 16,
    color: '#111',
  },
  bubbleTextUser: {
    color: '#fff',
  },
  loadingText: {
    fontSize: 14,
    color: '#666',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 8,
    paddingBottom: 10,
    backgroundColor: '#f0f0f0',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#ccc',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 40,
    maxHeight: 100,
    backgroundColor: '#fff',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    color: '#111',
  },
  sendBtn: {
    justifyContent: 'center',
    paddingHorizontal: 18,
    height: 40,
    backgroundColor: '#25d366',
    borderRadius: 20,
  },
  sendBtnDisabled: {
    backgroundColor: '#ccc',
  },
  sendBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  cameraContainer: {
    flex: 1,
    backgroundColor: '#000',
  },
  camera: {
    flex: 1,
  },
  cameraOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
    paddingTop: 16,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  cameraHint: {
    color: '#fff',
    fontSize: 16,
    marginBottom: 16,
  },
  cameraButtons: {
    flexDirection: 'row',
    gap: 20,
  },
  captureBtn: {
    backgroundColor: '#25d366',
    paddingHorizontal: 32,
    paddingVertical: 14,
    borderRadius: 30,
  },
  captureBtnText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '700',
  },
  cancelBtn: {
    backgroundColor: '#666',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderRadius: 30,
  },
  cancelBtnText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  leaveForm: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
  },
  leaveFormTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#1a1a2e',
    marginBottom: 20,
    textAlign: 'center',
  },
  leaveLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#555',
    marginBottom: 6,
    marginTop: 12,
  },
  typeRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  typeChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#f0f0f0',
  },
  typeChipActive: {
    backgroundColor: '#1a1a2e',
  },
  typeChipText: {
    fontSize: 14,
    color: '#555',
    fontWeight: '500',
  },
  typeChipTextActive: {
    color: '#fff',
  },
  leaveInput: {
    backgroundColor: '#f5f5f5',
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    color: '#111',
  },
  leaveActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 24,
  },
  leaveSubmitBtn: {
    flex: 1,
    backgroundColor: '#25d366',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  leaveSubmitText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  leaveCancelBtn: {
    flex: 1,
    backgroundColor: '#eee',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  leaveCancelText: {
    color: '#555',
    fontSize: 16,
    fontWeight: '600',
  },
  confirmBox: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 24,
    margin: 20,
  },
  confirmTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1a1a2e',
    marginBottom: 12,
    textAlign: 'center',
  },
  confirmMessage: {
    fontSize: 15,
    color: '#555',
    marginBottom: 20,
    textAlign: 'center',
  },
  confirmActions: {
    gap: 12,
  },
  confirmBtn: {
    backgroundColor: '#25d366',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  confirmBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '700',
  },
  cancelConfirmBtn: {
    backgroundColor: '#eee',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  cancelConfirmText: {
    color: '#555',
    fontSize: 16,
    fontWeight: '600',
  },
});
