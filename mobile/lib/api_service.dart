import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:file_picker/file_picker.dart';
import 'package:http/http.dart' as http;

class ApiService {
  static const _storage = FlutterSecureStorage();
  static const _baseKey = 'medihome_api_base';
  static const _tokenKey = 'medihome_access_token';
  static const _userKey = 'medihome_cached_user';

  static Future<String?> baseUrl() => _storage.read(key: _baseKey);
  static Future<Map<String, String>> socketConnectionDetails() async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final base = await _url();
    return {
      'url': base.replaceFirst(RegExp(r'/api/v1/?$'), ''),
      'token': token,
    };
  }

  static Future<Map<String, dynamic>> iceConfig() async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    return _request('messages/ice-config', token: token);
  }

  static Future<void> setBaseUrl(String value) async {
    var clean = value.trim().replaceAll(RegExp(r'/+$'), '');
    if (clean.endsWith('/api/v1')) clean = clean.substring(0, clean.length - 7);
    if (!clean.startsWith('https://') && !clean.startsWith('http://')) {
      throw Exception('Enter a complete URL starting with https:// or http://');
    }
    await _storage.write(key: _baseKey, value: '$clean/api/v1');
  }

  static Future<String> _url() async {
    final base = await baseUrl();
    if (base == null || base.isEmpty) {
      throw Exception(
        'Set your MediHome server address using the settings icon first.',
      );
    }
    return base;
  }

  static Future<Map<String, dynamic>> _request(
    String path, {
    Map<String, dynamic>? body,
    String? token,
  }) async {
    final url = Uri.parse('${await _url()}/$path');
    final response =
        await (body == null
                ? http.get(
                    url,
                    headers: {
                      'ngrok-skip-browser-warning': 'true',
                      if (token != null) 'Authorization': 'Bearer $token',
                    },
                  )
                : http.post(
                    url,
                    headers: {
                      'Content-Type': 'application/json',
                      'ngrok-skip-browser-warning': 'true',
                      if (token != null) 'Authorization': 'Bearer $token',
                    },
                    body: jsonEncode(body),
                  ))
            .timeout(const Duration(seconds: 40));
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Exception(decoded['error'] ?? 'Request failed. Please try again.');
    }
    return decoded;
  }

  static Future<Map<String, dynamic>> login(
    String email,
    String password,
  ) async {
    final result = await _request(
      'auth/login',
      body: {'email': email.trim(), 'password': password},
    );
    await _storage.write(key: _tokenKey, value: result['token'] as String);
    final user = Map<String, dynamic>.from(result['user'] as Map);
    await _storage.write(key: _userKey, value: jsonEncode(user));
    return user;
  }

  static Future<String> register(
    String name,
    String email,
    String phone,
    String password,
  ) async {
    final result = await _request(
      'auth/register',
      body: {
        'fullName': name.trim(),
        'email': email.trim(),
        'phone': phone.trim(),
        'password': password,
      },
    );
    return result['message'] as String? ??
        'Account created. Verify your email to continue.';
  }

  static Future<String> resendVerification(String email) async {
    final result = await _request(
      'auth/resend-verification',
      body: {'email': email.trim()},
    );
    return result['message'] as String? ??
        'If verification is still required, a new link will be sent.';
  }

  static Future<String> requestPasswordReset(String email) async {
    final result = await _request(
      'auth/forgot-password',
      body: {'email': email.trim()},
    );
    return result['message'] as String? ??
        'If an eligible account exists, reset instructions will be sent.';
  }

  static Future<List<Map<String, dynamic>>> medicines({
    String query = '',
  }) async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final result = await _request(
      'medicines?q=${Uri.encodeQueryComponent(query)}',
      token: token,
    );
    return (result['medicines'] as List? ?? [])
        .map((item) => Map<String, dynamic>.from(item as Map))
        .toList();
  }

  static Future<Map<String, dynamic>> dashboard({
    String workspace = 'patient',
  }) async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    return _request(
      'dashboard?workspace=${Uri.encodeQueryComponent(workspace)}',
      token: token,
    );
  }

  static Future<Map<String, dynamic>> _authorized(
    String path, {
    Map<String, dynamic>? body,
  }) async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    return _request(path, body: body, token: token);
  }

  static Future<Map<String, dynamic>> askCareAssistant({
    required String message,
    required List<Map<String, String>> history,
    bool includeHealthContext = false,
    Map<String, String>? image,
  }) => _authorized(
    'assistant/chat',
    body: {
      'message': message,
      'history': history,
      'includeHealthContext': includeHealthContext,
      if (image != null) 'image': image,
    },
  );

  static Future<List<Map<String, dynamic>>> providers({
    String query = '',
  }) async {
    final r = await _authorized(
      'providers?q=' + Uri.encodeQueryComponent(query),
    );
    return (r['providers'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<List<Map<String, dynamic>>> appointments() async {
    final r = await _authorized('appointments');
    return (r['appointments'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<void> bookAppointment({
    required int providerId,
    required String appointmentAt,
    required String reason,
  }) async {
    await _authorized(
      'appointments',
      body: {
        'providerId': providerId,
        'appointmentAt': appointmentAt,
        'reason': reason,
      },
    );
  }

  static Future<Map<String, dynamic>> homeVisits() =>
      _authorized('home-visits');
  static Future<void> requestHomeVisit({
    required String profession,
    required String description,
    required String address,
    required String preferredAt,
    int? providerId,
  }) async {
    await _authorized(
      'home-visits',
      body: {
        'profession': profession,
        'description': description,
        'address': address,
        'preferredAt': preferredAt,
        if (providerId != null) 'providerId': providerId,
      },
    );
  }

  static Future<List<Map<String, dynamic>>> contacts(String query) async {
    final r = await _authorized(
      'messages/contacts?q=' + Uri.encodeQueryComponent(query),
    );
    return (r['contacts'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<List<Map<String, dynamic>>> messageThreads() async {
    final r = await _authorized('messages/threads');
    return (r['threads'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<String> imageUrl(String? path) async {
    if (path == null || path.isEmpty) return '';
    final api = await _url();
    final base = api.replaceFirst(RegExp(r'/api/v1/?$'), '');
    if (path.startsWith('https://') || path.startsWith('http://')) return path;
    if (!path.contains('/'))
      return '$api/profile/photo/${Uri.encodeComponent(path)}';
    return base + '/' + path.replaceFirst(RegExp(r'^/+'), '');
  }

  static Future<Map<String, dynamic>> profile() => _authorized('profile');

  static Future<Map<String, dynamic>> settings() => _authorized('settings');

  static Future<Map<String, dynamic>> updateSettings({
    required bool emailNotifications,
    required bool medicationEmail,
  }) => _authorized(
    'settings',
    body: {
      'emailNotifications': emailNotifications,
      'medicationEmail': medicationEmail,
    },
  );

  static Future<void> updateProfile({
    required String fullName,
    required String phone,
  }) async {
    await _authorized('profile', body: {'fullName': fullName, 'phone': phone});
  }

  static Future<void> changePassword({
    required String currentPassword,
    required String newPassword,
  }) async {
    await _authorized(
      'profile/password',
      body: {'currentPassword': currentPassword, 'newPassword': newPassword},
    );
  }

  static Future<Map<String, dynamic>> switchWorkspace(String mode) async {
    final result = await _authorized('workspace/switch', body: {'mode': mode});
    final raw = await _storage.read(key: _userKey);
    if (raw != null) {
      try {
        final user = Map<String, dynamic>.from(jsonDecode(raw) as Map);
        user['activeRole'] = result['activeRole'] ?? mode;
        user['role'] = result['role'] ?? user['role'];
        await _storage.write(key: _userKey, value: jsonEncode(user));
      } catch (_) {}
    }
    return result;
  }

  static Future<void> downloadMedicalDocument({
    required int id,
    required String filename,
    required String mimeType,
  }) async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final response = await http
        .get(
          Uri.parse('${await _url()}/records/documents/$id'),
          headers: {
            'Authorization': 'Bearer $token',
            'ngrok-skip-browser-warning': 'true',
          },
        )
        .timeout(const Duration(seconds: 45));
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw Exception('This medical document could not be downloaded.');
    final saved = await FilePicker.saveFile(
      fileName: filename,
      bytes: response.bodyBytes,
      mimeType: mimeType,
    );
    if (saved == null) throw Exception('Document save was cancelled.');
  }

  static Future<Map<String, dynamic>> uploadMedicalDocument({
    required String title,
    required String category,
  }) async {
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
    );
    if (picked.isEmpty || picked.first.path == null)
      throw Exception('Choose a PDF, JPG or PNG medical document.');
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('${await _url()}/records/documents'),
    );
    request.headers['Authorization'] = 'Bearer $token';
    request.headers['ngrok-skip-browser-warning'] = 'true';
    request.fields.addAll({'title': title, 'category': category});
    request.files.add(
      await http.MultipartFile.fromPath('document', picked.first.path!),
    );
    final response = await http.Response.fromStream(
      await request.send().timeout(const Duration(seconds: 60)),
    );
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw Exception(decoded['error'] ?? 'Medical document upload failed.');
    return decoded;
  }

  static Future<Map<String, dynamic>> applyAsProfessional({
    required String profession,
    required String regulator,
    required String registrationNumber,
    required String licenceNumber,
    required String specialization,
    required String address,
  }) async {
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
    );
    if (picked.isEmpty || picked.first.path == null)
      throw Exception(
        'Select your professional licence or registration document.',
      );
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('${await _url()}/applications/professional'),
    );
    request.headers['Authorization'] = 'Bearer $token';
    request.headers['ngrok-skip-browser-warning'] = 'true';
    request.fields.addAll({
      'profession': profession,
      'regulator': regulator,
      'registrationNumber': registrationNumber,
      'licenceNumber': licenceNumber,
      'specialization': specialization,
      'address': address,
      'consent': 'yes',
    });
    request.files.add(
      await http.MultipartFile.fromPath('licence_document', picked.first.path!),
    );
    final response = await http.Response.fromStream(
      await request.send().timeout(const Duration(seconds: 60)),
    );
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw Exception(decoded['error'] ?? 'Professional application failed.');
    return decoded;
  }

  static Future<String> uploadProfilePhoto() async {
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['jpg', 'jpeg', 'png', 'webp'],
    );
    if (picked.isEmpty || picked.first.path == null) return '';
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('${await _url()}/profile/photo'),
    );
    request.headers['Authorization'] = 'Bearer $token';
    request.headers['ngrok-skip-browser-warning'] = 'true';
    request.files.add(
      await http.MultipartFile.fromPath('profile_photo', picked.first.path!),
    );
    final response = await http.Response.fromStream(
      await request.send().timeout(const Duration(seconds: 45)),
    );
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Exception(decoded['error'] ?? 'Profile photo upload failed.');
    }
    return (decoded['profilePicture'] ?? '').toString();
  }

  static Future<List<Map<String, dynamic>>> messages(int peerId) async {
    final r = await _authorized('messages/' + peerId.toString());
    return (r['messages'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<void> sendMessage(int recipientId, String body) async {
    await _authorized(
      'messages',
      body: {'recipientId': recipientId, 'body': body},
    );
  }

  static Future<void> editMessage(int id, String body) async {
    await _authorized('messages/$id/edit', body: {'body': body});
  }

  static Future<void> unsendMessage(int id) async {
    await _authorized('messages/$id/unsend', body: {});
  }

  static Future<void> deleteMessage(int id) async {
    await _authorized('messages/$id/delete', body: {});
  }

  static Future<void> reactToMessage(int id, String emoji) async {
    await _authorized('messages/$id/react', body: {'emoji': emoji});
  }

  static final Map<int, Uint8List> _attachmentCache = {};

  static Future<Uint8List> messageAttachmentBytes(int messageId) async {
    final cached = _attachmentCache[messageId];
    if (cached != null) return cached;
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final response = await http
        .get(
          Uri.parse('${await _url()}/messages/files/$messageId'),
          headers: {
            'Authorization': 'Bearer $token',
            'ngrok-skip-browser-warning': 'true',
          },
        )
        .timeout(const Duration(seconds: 30));
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Exception('Attachment could not be loaded.');
    }
    _attachmentCache[messageId] = response.bodyBytes;
    return response.bodyBytes;
  }

  static Future<void> sendAttachment(
    int recipientId, {
    required String path,
    required String filename,
    String body = '',
  }) async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('${await _url()}/messages/attachment'),
    );
    request.headers['Authorization'] = 'Bearer $token';
    request.headers['ngrok-skip-browser-warning'] = 'true';
    request.fields['recipientId'] = recipientId.toString();
    request.fields['body'] = body;
    request.files.add(
      await http.MultipartFile.fromPath('attachment', path, filename: filename),
    );
    final streamed = await request.send().timeout(const Duration(seconds: 60));
    final response = await http.Response.fromStream(streamed);
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw Exception(decoded['error'] ?? 'Attachment upload failed.');
  }

  static Future<List<Map<String, dynamic>>> orders() async {
    final r = await _authorized('orders');
    return (r['orders'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<Map<String, dynamic>> placeOrder({
    required int productId,
    required int quantity,
    required String deliveryAddress,
    String customerNote = '',
  }) {
    return _authorized(
      'orders',
      body: {
        'productId': productId,
        'quantity': quantity,
        'deliveryAddress': deliveryAddress,
        'customerNote': customerNote,
      },
    );
  }

  static Future<Map<String, dynamic>> patientFeature(String feature) =>
      _authorized(feature == 'facilities' ? 'facilities' : feature);

  static Future<void> requestFacilityService({
    required int institutionId,
    required int serviceId,
    required String appointmentAt,
    required String reason,
  }) async {
    await _authorized(
      'facilities/$institutionId/appointments',
      body: {
        'serviceId': serviceId,
        'appointmentAt': appointmentAt,
        'reason': reason,
      },
    );
  }

  static Future<Map<String, dynamic>> professionalOverview() =>
      _authorized('professional/overview');

  static Future<Map<String, dynamic>> professionalSubscription() =>
      _authorized('professional/subscription');

  static Future<void> requestProfessionalUpgrade(String planCode) async {
    await _authorized(
      'professional/subscription/request',
      body: {'planCode': planCode},
    );
  }

  static Future<List<Map<String, dynamic>>> professionalAppointments() async {
    final r = await _authorized('professional/appointments');
    return (r['appointments'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<void> professionalAppointmentAction(
    int id,
    String decision,
  ) async {
    await _authorized(
      'professional/appointments/$id/status',
      body: {'decision': decision},
    );
  }

  static Future<Map<String, dynamic>> professionalHomeVisits() =>
      _authorized('professional/home-visits');
  static Future<void> acceptProfessionalVisit(int id) async {
    await _authorized('professional/home-visits/$id/accept', body: {});
  }

  static Future<void> professionalVisitAction(int id, String action) async {
    await _authorized(
      'professional/home-visits/$id/status',
      body: {'action': action},
    );
  }

  static Future<List<Map<String, dynamic>>> professionalPatients() async {
    final r = await _authorized('professional/patients');
    return (r['patients'] as List? ?? [])
        .map((v) => Map<String, dynamic>.from(v as Map))
        .toList();
  }

  static Future<Map<String, dynamic>> professionalPatientRecords(int id) =>
      _authorized('professional/patients/$id/records');
  static Future<void> createProfessionalRecord(
    int patientId,
    Map<String, dynamic> data,
  ) async {
    await _authorized('professional/patients/$patientId/records', body: data);
  }

  static Future<void> createProfessionalPrescription(
    int patientId,
    Map<String, dynamic> data,
  ) async {
    await _authorized(
      'professional/patients/$patientId/prescriptions',
      body: data,
    );
  }

  static Future<void> downloadProfessionalDocument({
    required int patientId,
    required int documentId,
    required String filename,
    required String mimeType,
  }) async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final response = await http
        .get(
          Uri.parse(
            '${await _url()}/professional/patients/$patientId/documents/$documentId',
          ),
          headers: {
            'Authorization': 'Bearer $token',
            'ngrok-skip-browser-warning': 'true',
          },
        )
        .timeout(const Duration(seconds: 45));
    if (response.statusCode < 200 || response.statusCode >= 300)
      throw Exception('This shared document could not be downloaded.');
    final saved = await FilePicker.saveFile(
      fileName: filename,
      bytes: response.bodyBytes,
      mimeType: mimeType,
    );
    if (saved == null) throw Exception('Document save was cancelled.');
  }

  static Future<Map<String, dynamic>> professionalInstitutions() =>
      _authorized('professional/institutions');

  static Future<void> respondToInstitutionInvite(
    int id,
    String decision,
  ) async {
    await _authorized(
      'professional/institutions/$id/respond',
      body: {'decision': decision},
    );
  }

  static Future<Map<String, dynamic>> applyToInstitution({
    required int institutionId,
    required String registrationNumber,
    required String regulator,
  }) async {
    final picked = await FilePicker.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['pdf', 'jpg', 'jpeg', 'png'],
    );
    if (picked.isEmpty || picked.first.path == null) {
      throw Exception('Choose your supporting registration document.');
    }
    final token = await _storage.read(key: _tokenKey);
    if (token == null) throw Exception('Please sign in again.');
    final request = http.MultipartRequest(
      'POST',
      Uri.parse(
        '${await _url()}/professional/institutions/$institutionId/apply',
      ),
    );
    request.headers['Authorization'] = 'Bearer $token';
    request.headers['ngrok-skip-browser-warning'] = 'true';
    request.fields.addAll({
      'registrationNumber': registrationNumber,
      'regulator': regulator,
    });
    request.files.add(
      await http.MultipartFile.fromPath(
        'credential_document',
        picked.first.path!,
      ),
    );
    final response = await http.Response.fromStream(
      await request.send().timeout(const Duration(seconds: 60)),
    );
    final decoded = response.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(response.body) as Map<String, dynamic>;
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw Exception(decoded['error'] ?? 'Institution application failed.');
    }
    return decoded;
  }

  static Future<void> checkoutProfessionalPlan({
    required String planCode,
    required String phoneNumber,
  }) async {
    await _authorized(
      'professional/subscription/checkout',
      body: {'planCode': planCode, 'phoneNumber': phoneNumber},
    );
  }

  static Future<Map<String, dynamic>> professionalSettings() =>
      _authorized('professional/settings');
  static Future<void> saveProfessionalSettings(
    Map<String, dynamic> data,
  ) async {
    await _authorized('professional/settings', body: data);
  }

  static Future<Map<String, dynamic>> shareRecords(String email) =>
      _authorized('records/access', body: {'email': email});

  static Future<void> revokeRecordsAccess(int providerId) async {
    await _authorized('records/access/$providerId/revoke', body: {});
  }

  static Future<void> registerPushToken(String token) async {
    await _authorized(
      'notifications/token',
      body: {'token': token, 'platform': 'android'},
    );
  }

  static Future<void> removePushToken([String? token]) async {
    await _authorized('notifications/token/remove', body: {'token': token});
  }

  static Future<Map<String, dynamic>?> restoreSession() async {
    final token = await _storage.read(key: _tokenKey);
    if (token == null || token.isEmpty) return null;
    Map<String, dynamic>? cached;
    final raw = await _storage.read(key: _userKey);
    if (raw != null) {
      try {
        cached = Map<String, dynamic>.from(jsonDecode(raw) as Map);
      } catch (_) {}
    }
    final wantedWorkspace = cached?['activeRole'] == 'professional'
        ? 'professional'
        : 'patient';
    try {
      final dash = await dashboard(workspace: wantedWorkspace);
      final user = Map<String, dynamic>.from(dash['user'] as Map);
      await _storage.write(key: _userKey, value: jsonEncode(user));
      return user;
    } catch (e) {
      final message = e.toString();
      if (message.contains('401') ||
          message.contains('session has expired') ||
          message.contains('not active')) {
        await logout();
        return null;
      }
      if (message.contains('403') && wantedWorkspace == 'professional') {
        try {
          final dash = await dashboard(workspace: 'patient');
          final user = Map<String, dynamic>.from(dash['user'] as Map);
          await _storage.write(key: _userKey, value: jsonEncode(user));
          return user;
        } catch (_) {}
      }
      // Keep the encrypted token and cached account if the server is temporarily unreachable.
      return cached;
    }
  }

  static Future<void> logout() async {
    final token = await _storage.read(key: _tokenKey);
    final base = await _storage.read(key: _baseKey);
    // Revoke this device's push registration before clearing the bearer token.
    if (token != null && base != null) {
      try {
        final fcm = await FirebaseMessaging.instance.getToken();
        if (fcm != null) {
          await http
              .post(
                Uri.parse('$base/notifications/token/remove'),
                headers: {
                  'Authorization': 'Bearer $token',
                  'Content-Type': 'application/json',
                  'ngrok-skip-browser-warning': 'true',
                },
                body: jsonEncode({'token': fcm}),
              )
              .timeout(const Duration(seconds: 4));
        }
      } catch (_) {}
    }
    await _storage.delete(key: _tokenKey);
    await _storage.delete(key: _userKey);
  }
}
