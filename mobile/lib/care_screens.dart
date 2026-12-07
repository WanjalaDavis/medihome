import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:record/record.dart';
import 'package:socket_io_client/socket_io_client.dart' as IO;

import 'api_service.dart';
import 'mobile_call_screen.dart';

const navy = Color(0xFF102A43),
    blue = Color(0xFF176B87),
    teal = Color(0xFF18A999),
    muted = Color(0xFF718096);
String apiError(Object e) => e.toString().replaceFirst('Exception: ', '');
String providerLabel(Map<String, dynamic> p) {
  final name = (p['full_name'] ?? 'Professional').toString().trim();
  final profession = (p['profession'] ?? '').toString().trim();
  final specialty = (p['specialization'] ?? '').toString().trim();
  final role = profession.isNotEmpty ? profession : specialty;
  return role.isEmpty ? name : '$name · $role';
}

String dateLabel(dynamic v) => v == null
    ? 'Date not set'
    : DateTime.tryParse(v.toString())?.toLocal().toString().substring(0, 16) ??
          v.toString();
String apiDate(DateTime d) =>
    d.year.toString().padLeft(4, '0') +
    '-' +
    d.month.toString().padLeft(2, '0') +
    '-' +
    d.day.toString().padLeft(2, '0') +
    'T' +
    d.hour.toString().padLeft(2, '0') +
    ':' +
    d.minute.toString().padLeft(2, '0');
Future<DateTime?> chooseDate(BuildContext c) async {
  final n = DateTime.now();
  final d = await showDatePicker(
    context: c,
    initialDate: n.add(const Duration(days: 1)),
    firstDate: n,
    lastDate: n.add(const Duration(days: 365)),
  );
  if (d == null || !c.mounted) return null;
  final t = await showTimePicker(
    context: c,
    initialTime: const TimeOfDay(hour: 9, minute: 0),
  );
  return t == null ? null : DateTime(d.year, d.month, d.day, t.hour, t.minute);
}

class AppointmentsScreen extends StatefulWidget {
  const AppointmentsScreen({super.key});
  @override
  State<AppointmentsScreen> createState() => _AppointmentsScreenState();
}

class _AppointmentsScreenState extends State<AppointmentsScreen> {
  List<Map<String, dynamic>> providers = [], items = [];
  int? provider;
  DateTime? when;
  bool busy = false;
  String? error;
  final reason = TextEditingController();
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    reason.dispose();
    super.dispose();
  }

  Future<void> load() async {
    setState(() => busy = true);
    try {
      final r = await Future.wait([
        ApiService.providers(),
        ApiService.appointments(),
      ]);
      if (mounted)
        setState(() {
          providers = r[0];
          items = r[1];
          error = null;
          busy = false;
        });
    } catch (e) {
      if (mounted)
        setState(() {
          error = apiError(e);
          busy = false;
        });
    }
  }

  Future<void> book() async {
    if (provider == null || when == null || reason.text.trim().length < 5) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Choose a professional, date and reason.'),
        ),
      );
      return;
    }
    setState(() => busy = true);
    try {
      await ApiService.bookAppointment(
        providerId: provider!,
        appointmentAt: apiDate(when!),
        reason: reason.text.trim(),
      );
      reason.clear();
      when = null;
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Appointment request sent.')),
        );
        await load();
      }
    } catch (e) {
      if (mounted) {
        setState(() => busy = false);
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      title: const Text('Appointments'),
      actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))],
    ),
    body: RefreshIndicator(
      onRefresh: load,
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Book a professional',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.bold,
                      color: navy,
                    ),
                  ),
                  const SizedBox(height: 14),
                  DropdownButtonFormField<int>(
                    value: provider,
                    decoration: const InputDecoration(
                      labelText: 'Verified professional',
                    ),
                    items: providers
                        .map(
                          (p) => DropdownMenuItem(
                            value: (p['id'] as num).toInt(),
                            child: SizedBox(
                              width: 250,
                              child: Text(
                                providerLabel(p),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          ),
                        )
                        .toList(),
                    onChanged: (v) => setState(() => provider = v),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () async {
                      final d = await chooseDate(c);
                      if (d != null) setState(() => when = d);
                    },
                    icon: const Icon(Icons.calendar_month),
                    label: Text(
                      when == null
                          ? 'Choose date and time'
                          : when.toString().substring(0, 16),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: reason,
                    minLines: 2,
                    maxLines: 4,
                    decoration: const InputDecoration(
                      labelText: 'Reason for appointment',
                    ),
                  ),
                  const SizedBox(height: 12),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: busy ? null : book,
                      child: const Text('Send request'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 12),
            child: Text(
              'Your appointment requests',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                color: navy,
              ),
            ),
          ),
          if (error != null)
            Text(error!, style: const TextStyle(color: Colors.red)),
          if (items.isEmpty) const Text('No appointment requests yet.'),
          ...items.map(
            (a) => ListTile(
              tileColor: Colors.white,
              title: Text(
                (a['provider_name'] ?? a['institution_name'] ?? 'Facility')
                    .toString(),
              ),
              subtitle: Text(
                dateLabel(a['appointment_at']) +
                    ' · ' +
                    (a['reason'] ?? '').toString(),
              ),
              trailing: Text(
                (a['status'] ?? 'pending').toString().toUpperCase(),
                style: const TextStyle(color: teal, fontSize: 14),
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

class HomeVisitsScreen extends StatefulWidget {
  const HomeVisitsScreen({super.key});
  @override
  State<HomeVisitsScreen> createState() => _HomeVisitsScreenState();
}

class _HomeVisitsScreenState extends State<HomeVisitsScreen> {
  final description = TextEditingController(),
      address = TextEditingController();
  String profession = 'nurse';
  int? provider;
  DateTime? when;
  bool busy = false;
  List<Map<String, dynamic>> providers = [], items = [];
  String? error;
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    description.dispose();
    address.dispose();
    super.dispose();
  }

  Future<void> load() async {
    try {
      final r = await ApiService.homeVisits();
      if (mounted)
        setState(() {
          providers = List<Map<String, dynamic>>.from(r['providers'] ?? []);
          items = List<Map<String, dynamic>>.from(r['requests'] ?? []);
          error = null;
        });
    } catch (e) {
      if (mounted) setState(() => error = apiError(e));
    }
  }

  Future<void> submit() async {
    if (description.text.trim().length < 10 ||
        address.text.trim().length < 5 ||
        when == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Complete the description, address and visit time.'),
        ),
      );
      return;
    }
    setState(() => busy = true);
    try {
      await ApiService.requestHomeVisit(
        profession: profession,
        description: description.text.trim(),
        address: address.text.trim(),
        preferredAt: apiDate(when!),
        providerId: provider,
      );
      description.clear();
      if (mounted) {
        setState(() {
          busy = false;
          when = null;
          provider = null;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Home visit request submitted.')),
        );
        await load();
      }
    } catch (e) {
      if (mounted) {
        setState(() => busy = false);
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
      }
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      title: const Text('Home healthcare'),
      actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))],
    ),
    body: RefreshIndicator(
      onRefresh: load,
      child: ListView(
        padding: const EdgeInsets.all(18),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                children: [
                  const Align(
                    alignment: Alignment.centerLeft,
                    child: Text(
                      'Request care at home',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.bold,
                        color: navy,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    value: profession,
                    decoration: const InputDecoration(
                      labelText: 'Professional needed',
                    ),
                    items:
                        const [
                              'doctor',
                              'nurse',
                              'clinical officer',
                              'physiotherapist',
                              'nutritionist',
                              'other healthcare professional',
                            ]
                            .map(
                              (v) => DropdownMenuItem(value: v, child: Text(v)),
                            )
                            .toList(),
                    onChanged: (v) => setState(() => profession = v ?? 'nurse'),
                  ),
                  const SizedBox(height: 10),
                  DropdownButtonFormField<int>(
                    value: provider,
                    decoration: const InputDecoration(
                      labelText: 'Professional (optional)',
                    ),
                    items: [
                      const DropdownMenuItem<int>(
                        value: null,
                        child: Text('Let MediHome match me'),
                      ),
                      ...providers.map(
                        (p) => DropdownMenuItem(
                          value: (p['id'] as num).toInt(),
                          child: Text(
                            (p['full_name'] ?? '').toString(),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ),
                    ],
                    onChanged: (v) => setState(() => provider = v),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: description,
                    minLines: 2,
                    maxLines: 4,
                    decoration: const InputDecoration(
                      labelText: 'Describe the care you need',
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: address,
                    decoration: const InputDecoration(
                      labelText: 'Visit address / landmark',
                      prefixIcon: Icon(Icons.location_on_outlined),
                    ),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () async {
                      final d = await chooseDate(c);
                      if (d != null) setState(() => when = d);
                    },
                    icon: const Icon(Icons.calendar_month),
                    label: Text(
                      when == null
                          ? 'Preferred visit date and time'
                          : when.toString().substring(0, 16),
                    ),
                  ),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: busy ? null : submit,
                      child: const Text('Submit home visit request'),
                    ),
                  ),
                ],
              ),
            ),
          ),
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 12),
            child: Text(
              'Your requests',
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                color: navy,
              ),
            ),
          ),
          if (error != null)
            Text(error!, style: const TextStyle(color: Colors.red)),
          if (items.isEmpty) const Text('No home visit requests yet.'),
          ...items.map(
            (r) => ListTile(
              tileColor: Colors.white,
              title: Text(
                (r['provider_name'] ?? 'Waiting for a professional match')
                    .toString(),
              ),
              subtitle: Text(
                (r['profession_needed'] ?? '').toString() +
                    ' · ' +
                    dateLabel(r['preferred_at']) +
                    '\n' +
                    (r['address'] ?? '').toString(),
              ),
              isThreeLine: true,
              trailing: Text(
                (r['status'] ?? 'pending').toString().toUpperCase(),
                style: const TextStyle(fontSize: 13, color: teal),
              ),
            ),
          ),
        ],
      ),
    ),
  );
}

class MessagesScreen extends StatefulWidget {
  const MessagesScreen({super.key});
  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  final search = TextEditingController();
  List<Map<String, dynamic>> threads = [], contacts = [];
  bool busy = true, searching = false;
  String? error;
  Timer? timer;
  @override
  void initState() {
    super.initState();
    load();
    timer = Timer.periodic(
      const Duration(seconds: 12),
      (_) => load(silent: true),
    );
  }

  @override
  void dispose() {
    timer?.cancel();
    search.dispose();
    super.dispose();
  }

  Future<void> load({bool silent = false}) async {
    if (!silent && mounted) setState(() => busy = true);
    try {
      final r = await ApiService.messageThreads();
      if (mounted)
        setState(() {
          threads = r;
          busy = false;
          error = null;
        });
    } catch (e) {
      if (mounted)
        setState(() {
          busy = false;
          error = apiError(e);
        });
    }
  }

  Future<void> find() async {
    if (search.text.trim().length < 2) {
      setState(() => contacts = []);
      return;
    }
    setState(() => busy = true);
    try {
      final r = await ApiService.contacts(search.text.trim());
      if (mounted)
        setState(() {
          contacts = r;
          busy = false;
        });
    } catch (e) {
      if (mounted)
        setState(() {
          busy = false;
          error = apiError(e);
        });
    }
  }

  String display(Map<String, dynamic> p) =>
      (p['organisation_name'] ?? p['full_name'] ?? 'MediHome contact')
          .toString();
  void open(Map<String, dynamic> p) {
    Navigator.push(
      context,
      MaterialPageRoute(builder: (_) => ConversationScreen(peer: p)),
    ).then((_) => load());
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    backgroundColor: const Color(0xFFF4F8F6),
    appBar: AppBar(
      backgroundColor: const Color(0xFF07513C),
      foregroundColor: Colors.white,
      title: const Text(
        'Messages',
        style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800),
      ),
      actions: [
        IconButton(onPressed: load, icon: const Icon(Icons.refresh_rounded)),
      ],
    ),
    body: Column(
      children: [
        Container(
          color: const Color(0xFF07513C),
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
          child: TextField(
            controller: search,
            onChanged: (v) {
              setState(() => searching = v.trim().length >= 2);
              if (v.trim().length >= 2) find();
            },
            decoration: InputDecoration(
              hintText: 'Search people, pharmacies or hospitals',
              prefixIcon: const Icon(Icons.search_rounded),
              suffixIcon: search.text.isEmpty
                  ? null
                  : IconButton(
                      onPressed: () {
                        search.clear();
                        setState(() => searching = false);
                        load();
                      },
                      icon: const Icon(Icons.close),
                    ),
              filled: true,
              fillColor: Colors.white,
              contentPadding: const EdgeInsets.symmetric(vertical: 12),
              border: OutlineInputBorder(
                borderRadius: BorderRadius.circular(16),
                borderSide: BorderSide.none,
              ),
            ),
          ),
        ),
        if (busy) const LinearProgressIndicator(minHeight: 2, color: teal),
        if (error != null)
          Padding(
            padding: const EdgeInsets.all(10),
            child: Text(
              error!,
              style: const TextStyle(color: Colors.red, fontSize: 14),
            ),
          ),
        Expanded(child: searching ? _contacts() : _threads()),
      ],
    ),
    floatingActionButton: FloatingActionButton(
      backgroundColor: teal,
      foregroundColor: Colors.white,
      onPressed: () {
        setState(() => searching = true);
        search.clear();
        contacts = [];
      },
      child: const Icon(Icons.chat_rounded),
    ),
  );
  Widget _threads() {
    if (threads.isEmpty && !busy)
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(30),
          child: Text(
            'Your conversations will appear here. Tap the chat button to find a verified professional, pharmacy or healthcare facility.',
            textAlign: TextAlign.center,
            style: TextStyle(color: muted, fontSize: 13, height: 1.6),
          ),
        ),
      );
    return RefreshIndicator(
      onRefresh: load,
      child: ListView.separated(
        itemCount: threads.length,
        padding: const EdgeInsets.only(top: 5, bottom: 90),
        separatorBuilder: (_, __) => const Divider(height: 1, indent: 78),
        itemBuilder: (c, i) {
          final p = threads[i],
              last = Map<String, dynamic>.from(p['last_message'] as Map? ?? {});
          final unread = (p['unread_count'] as num?)?.toInt() ?? 0;
          return ListTile(
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 7,
            ),
            leading: _ChatAvatar(
              name: display(p),
              path: p['profile_picture']?.toString(),
            ),
            title: Text(
              display(p),
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w800,
                color: navy,
              ),
            ),
            subtitle: Text(
              (last['body'] ??
                      last['attachment_name'] ??
                      'Start a conversation')
                  .toString(),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 14,
                color: unread > 0 ? navy : muted,
                fontWeight: unread > 0 ? FontWeight.w700 : FontWeight.w500,
              ),
            ),
            trailing: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  _chatTime(last['created_at']),
                  style: const TextStyle(fontSize: 14, color: muted),
                ),
                if (unread > 0)
                  Container(
                    margin: const EdgeInsets.only(top: 5),
                    padding: const EdgeInsets.all(6),
                    decoration: const BoxDecoration(
                      color: teal,
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      unread.toString(),
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 13,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
              ],
            ),
            onTap: () => open(p),
          );
        },
      ),
    );
  }

  Widget _contacts() => contacts.isEmpty
      ? const Center(
          child: Text(
            'Search for a name or email address.',
            style: TextStyle(color: muted, fontSize: 13),
          ),
        )
      : ListView(
          children: contacts
              .map(
                (p) => ListTile(
                  leading: _ChatAvatar(
                    name: display(p),
                    path: p['profile_picture']?.toString(),
                  ),
                  title: Text(
                    display(p),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  subtitle: Text(
                    (p['profession'] ?? p['role'] ?? '').toString() +
                        ' · ' +
                        (p['email'] ?? '').toString(),
                    style: const TextStyle(fontSize: 13, color: muted),
                  ),
                  onTap: () => open(p),
                ),
              )
              .toList(),
        );
}

class _ChatAvatar extends StatelessWidget {
  const _ChatAvatar({required this.name, this.path});
  final String name;
  final String? path;
  @override
  Widget build(BuildContext c) => FutureBuilder<String>(
    future: ApiService.imageUrl(path),
    builder: (c, s) => CircleAvatar(
      radius: 24,
      backgroundColor: const Color(0xFFE1F1E9),
      backgroundImage: s.hasData && s.data!.isNotEmpty
          ? NetworkImage(
              s.data!,
              headers: const {'ngrok-skip-browser-warning': 'true'},
            )
          : null,
      child: s.hasData && s.data!.isNotEmpty
          ? null
          : Text(
              name.isEmpty ? 'M' : name.substring(0, 1).toUpperCase(),
              style: const TextStyle(color: navy, fontWeight: FontWeight.w800),
            ),
    ),
  );
}

class ConversationScreen extends StatefulWidget {
  const ConversationScreen({super.key, required this.peer});
  final Map<String, dynamic> peer;
  @override
  State<ConversationScreen> createState() => _ConversationScreenState();
}

class _ConversationScreenState extends State<ConversationScreen> {
  final input = TextEditingController();
  final scroll = ScrollController();
  final recorder = AudioRecorder();
  final audioPlayer = AudioPlayer();
  StreamSubscription<PlayerState>? playerSubscription;
  IO.Socket? socket;
  Timer? typingTimer;
  bool peerTyping = false;
  bool peerOnline = false;
  bool callScreenOpen = false;
  bool incomingCallHandling = false;
  final List<Map<String, dynamic>> queuedCallCandidates = [];
  List<Map<String, dynamic>> items = [];
  bool busy = false;
  bool recording = false;
  bool audioPlaying = false;
  int? playingMessageId;
  String? error;
  Timer? timer;
  int get peer => (widget.peer['id'] as num).toInt();
  String get name =>
      (widget.peer['organisation_name'] ??
              widget.peer['full_name'] ??
              'Conversation')
          .toString();
  @override
  void initState() {
    super.initState();
    playerSubscription = audioPlayer.onPlayerStateChanged.listen((state) {
      if (mounted) setState(() => audioPlaying = state == PlayerState.playing);
    });
    load();
    _connectSocket();
    timer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => load(silent: true),
    );
  }

  Future<void> _connectSocket() async {
    try {
      final details = await ApiService.socketConnectionDetails();
      if (!mounted) return;
      final client = IO.io(
        details['url'],
        IO.OptionBuilder()
            .setTransports(['websocket'])
            .setAuth({'token': details['token']})
            .disableAutoConnect()
            .build(),
      );
      socket = client;
      client.onConnect((_) => client.emit('chat:join', {'peerId': peer}));
      client.on('chat:new-message', (data) {
        if (!mounted) return;
        if (data is Map && int.tryParse('${data['sender_id']}') == peer)
          load(silent: true);
      });
      client.on('chat:typing', (data) {
        if (!mounted || data is! Map || int.tryParse('${data['from']}') != peer)
          return;
        setState(() => peerTyping = data['typing'] == true);
      });
      client.on('presence:update', (data) {
        if (!mounted ||
            data is! Map ||
            int.tryParse('${data['userId']}') != peer)
          return;
        setState(() => peerOnline = data['online'] == true);
      });
      client.on('call:incoming', (data) {
        if (data is Map && int.tryParse('${data['from']}') == peer) {
          _handleIncomingCall(Map<String, dynamic>.from(data));
        }
      });
      client.on('call:signal', (data) {
        if (!callScreenOpen &&
            data is Map &&
            int.tryParse('${data['from']}') == peer) {
          queuedCallCandidates.add(
            Map<String, dynamic>.from(data['candidate'] as Map),
          );
        }
      });
      client.onDisconnect((_) {
        if (mounted) setState(() => peerOnline = false);
      });
      client.connect();
    } catch (_) {
      // Keep the periodic refresh as a fallback if realtime is unavailable.
    }
  }

  Future<void> _handleIncomingCall(Map<String, dynamic> data) async {
    final activeSocket = socket;
    if (!mounted ||
        activeSocket == null ||
        incomingCallHandling ||
        callScreenOpen) {
      return;
    }
    incomingCallHandling = true;
    try {
      final rawOffer = data['offer'];
      if (rawOffer is! Map ||
          rawOffer['sdp'] == null ||
          rawOffer['type'] == null) {
        activeSocket.emit('call:end', {'to': peer});
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text(
                'This incoming call could not be opened. Ask the caller to try again.',
              ),
            ),
          );
        }
        return;
      }
      final kind = data['kind'] == 'video' ? 'video' : 'audio';
      final accepted = await showDialog<bool>(
        context: context,
        barrierDismissible: false,
        builder: (ctx) => AlertDialog(
          title: Text('${data['name'] ?? name} is calling'),
          content: Text(
            kind == 'video' ? 'Incoming video call' : 'Incoming voice call',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Decline'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Accept'),
            ),
          ],
        ),
      );
      if (!mounted) return;
      if (accepted != true || !activeSocket.connected) {
        activeSocket.emit('call:end', {'to': peer});
        return;
      }
      final offer = Map<String, dynamic>.from(rawOffer);
      final initialCandidates = List<Map<String, dynamic>>.from(
        queuedCallCandidates,
      );
      queuedCallCandidates.clear();
      callScreenOpen = true;
      await Navigator.push(
        context,
        MaterialPageRoute(
          builder: (_) => MobileCallScreen(
            socket: activeSocket,
            peerId: peer,
            peerName: name,
            kind: kind,
            incomingOffer: offer,
            initialCandidates: initialCandidates,
          ),
        ),
      );
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text('Unable to open incoming call: ${apiError(e)}'),
          ),
        );
      }
      activeSocket.emit('call:end', {'to': peer});
    } finally {
      callScreenOpen = false;
      incomingCallHandling = false;
    }
  }

  void _startCall(String kind) {
    final client = socket;
    if (client == null || !client.connected) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Connecting to messaging. Please try again in a moment.',
          ),
        ),
      );
      return;
    }
    callScreenOpen = true;
    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (_) => MobileCallScreen(
          socket: client,
          peerId: peer,
          peerName: name,
          kind: kind,
        ),
      ),
    ).then((_) => callScreenOpen = false);
  }

  void _handleTyping(String _) {
    socket?.emit('chat:typing', {'to': peer, 'typing': true});
    typingTimer?.cancel();
    typingTimer = Timer(const Duration(milliseconds: 900), () {
      socket?.emit('chat:typing', {'to': peer, 'typing': false});
    });
  }

  @override
  void dispose() {
    timer?.cancel();
    typingTimer?.cancel();
    socket?.dispose();
    playerSubscription?.cancel();
    audioPlayer.dispose();
    recorder.dispose();
    input.dispose();
    scroll.dispose();
    super.dispose();
  }

  Future<void> load({bool silent = false}) async {
    try {
      final r = await ApiService.messages(peer);
      if (!mounted) return;
      setState(() {
        items = r;
        error = null;
      });
      if (!silent)
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (scroll.hasClients) scroll.jumpTo(scroll.position.maxScrollExtent);
        });
    } catch (e) {
      if (mounted) setState(() => error = apiError(e));
    }
  }

  Future<void> send() async {
    final value = input.text.trim();
    if (value.isEmpty || busy) return;
    setState(() => busy = true);
    try {
      await ApiService.sendMessage(peer, value);
      typingTimer?.cancel();
      socket?.emit('chat:typing', {'to': peer, 'typing': false});
      input.clear();
      await load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _attach() async {
    try {
      final result = await FilePicker.pickFiles(
        type: FileType.custom,
        allowedExtensions: [
          'jpg',
          'jpeg',
          'png',
          'webp',
          'gif',
          'pdf',
          'doc',
          'docx',
          'webm',
          'ogg',
          'm4a',
          'mp3',
        ],
      );
      if (result == null || result.isEmpty) return;
      final selected = result.single;
      final selectedPath = selected.path;
      if (selectedPath == null)
        throw Exception('This file cannot be accessed on this device.');
      setState(() => busy = true);
      await ApiService.sendAttachment(
        peer,
        path: selectedPath,
        filename: selected.name,
      );
      await load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> _toggleVoiceRecording() async {
    if (recording) {
      try {
        final path = await recorder.stop();
        if (mounted) setState(() => recording = false);
        if (path == null) return;
        final file = File(path);
        final size = await file.length();
        if (size < 1000) throw Exception('The voice recording is empty.');
        setState(() => busy = true);
        final name = 'voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
        await ApiService.sendAttachment(
          peer,
          path: path,
          filename: name,
          body: 'Voice message',
        );
        await load();
      } catch (e) {
        if (mounted)
          ScaffoldMessenger.of(context)
              .showSnackBar(SnackBar(content: Text(apiError(e))));
      } finally {
        if (mounted) setState(() => busy = false);
      }
      return;
    }
    try {
      if (!await recorder.hasPermission())
        throw Exception(
          'Microphone permission is required to record a voice message.',
        );
      final path =
          '${Directory.systemTemp.path}${Platform.pathSeparator}medihome_voice_${DateTime.now().millisecondsSinceEpoch}.m4a';
      await recorder.start(
        const RecordConfig(encoder: AudioEncoder.aacLc),
        path: path,
      );
      if (mounted) setState(() => recording = true);
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    }
  }

  Future<void> _playAudio(Map<String, dynamic> m) async {
    final id = (m['id'] as num).toInt();
    try {
      if (playingMessageId == id && audioPlaying) {
        await audioPlayer.stop();
        return;
      }
      final bytes = await ApiService.messageAttachmentBytes(id);
      if (!mounted) return;
      setState(() => playingMessageId = id);
      await audioPlayer.play(BytesSource(bytes));
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    }
  }

  Future<void> _downloadAttachment(Map<String, dynamic> m) async {
    try {
      final id = (m['id'] as num).toInt();
      final filename = (m['attachment_name'] ?? 'MediHome-attachment')
          .toString();
      final bytes = await ApiService.messageAttachmentBytes(id);
      final saved = await FilePicker.saveFile(fileName: filename, bytes: bytes);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            saved == null
                ? 'Save cancelled.'
                : 'Attachment saved successfully.',
          ),
        ),
      );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    }
  }

  Widget _attachmentPreview(Map<String, dynamic> m) {
    final id = (m['id'] as num).toInt();
    final mime = (m['attachment_mime'] ?? '').toString();
    final filename = (m['attachment_name'] ?? 'Attachment').toString();
    if (mime.startsWith('image/')) {
      return Padding(
        padding: const EdgeInsets.only(bottom: 7),
        child: ClipRRect(
          borderRadius: BorderRadius.circular(10),
          child: FutureBuilder<Uint8List>(
            future: ApiService.messageAttachmentBytes(id),
            builder: (context, snapshot) => snapshot.hasData
                ? Image.memory(snapshot.data!, width: 220, fit: BoxFit.cover)
                : Container(
                    width: 220,
                    height: 130,
                    color: const Color(0xFFEAF1EC),
                    alignment: Alignment.center,
                    child: snapshot.hasError
                        ? const Icon(
                            Icons.broken_image_outlined,
                            color: muted,
                            size: 30,
                          )
                        : const CircularProgressIndicator(strokeWidth: 2),
                  ),
          ),
        ),
      );
    }
    final icon = mime.startsWith('audio/')
        ? Icons.mic_none_rounded
        : (mime == 'application/pdf'
              ? Icons.picture_as_pdf_outlined
              : Icons.insert_drive_file_outlined);
    return InkWell(
      onTap: () =>
          mime.startsWith('audio/') ? _playAudio(m) : _downloadAttachment(m),
      borderRadius: BorderRadius.circular(9),
      child: Container(
        margin: const EdgeInsets.only(bottom: 7),
        padding: const EdgeInsets.all(10),
        decoration: BoxDecoration(
          color: const Color(0xFFEAF1EC),
          borderRadius: BorderRadius.circular(9),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, color: blue),
            const SizedBox(width: 8),
            Flexible(
              child: Text(
                filename,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(
                  fontSize: 12,
                  color: navy,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if (mime.startsWith('audio/')) ...[
              const SizedBox(width: 8),
              Icon(
                playingMessageId == id && audioPlaying
                    ? Icons.stop_circle_outlined
                    : Icons.play_circle_outline_rounded,
                color: teal,
              ),
            ] else ...[
              const SizedBox(width: 8),
              const Icon(Icons.download_rounded, color: teal, size: 18),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _messageMenu(Map<String, dynamic> m, bool mine) async {
    final id = (m['id'] as num?)?.toInt();
    if (id == null) return;
    final action = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.add_reaction_outlined),
              title: const Text('React'),
              onTap: () => Navigator.pop(ctx, 'react'),
            ),
            if (mine && m['message_type'] == 'text' && m['unsent_at'] == null)
              ListTile(
                leading: const Icon(Icons.edit_outlined),
                title: const Text('Edit message'),
                onTap: () => Navigator.pop(ctx, 'edit'),
              ),
            if (mine && m['unsent_at'] == null)
              ListTile(
                leading: const Icon(Icons.undo_rounded),
                title: const Text('Unsend for everyone'),
                onTap: () => Navigator.pop(ctx, 'unsend'),
              ),
            ListTile(
              leading: const Icon(Icons.delete_outline_rounded),
              title: const Text('Delete for me'),
              onTap: () => Navigator.pop(ctx, 'delete'),
            ),
          ],
        ),
      ),
    );
    if (action == null || !mounted) return;
    try {
      if (action == 'react') {
        final emoji = await showModalBottomSheet<String>(
          context: context,
          builder: (ctx) => SafeArea(
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children:
                  [
                        '\u{1F44D}',
                        '\u2764\uFE0F',
                        '\u{1F602}',
                        '\u{1F62E}',
                        '\u{1F622}',
                        '\u{1F64F}',
                        '\u{1F44F}',
                        '\u{1F389}',
                      ]
                      .map(
                        (e) => TextButton(
                          onPressed: () => Navigator.pop(ctx, e),
                          child: Text(
                            e,
                            style: const TextStyle(
                              fontSize: 25,
                              fontFamilyFallback: ['Noto Color Emoji'],
                            ),
                          ),
                        ),
                      )
                      .toList(),
            ),
          ),
        );
        if (emoji != null) await ApiService.reactToMessage(id, emoji);
      } else if (action == 'edit') {
        final controller = TextEditingController(
          text: (m['body'] ?? '').toString(),
        );
        final value = await showDialog<String>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: const Text('Edit message'),
            content: TextField(
              controller: controller,
              maxLines: 4,
              decoration: const InputDecoration(hintText: 'Message'),
            ),
            actions: [
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const Text('Cancel'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, controller.text.trim()),
                child: const Text('Save'),
              ),
            ],
          ),
        );
        controller.dispose();
        if (value != null && value.isNotEmpty)
          await ApiService.editMessage(id, value);
      } else if (action == 'unsend') {
        await ApiService.unsendMessage(id);
      } else if (action == 'delete') {
        await ApiService.deleteMessage(id);
      }
      await load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    backgroundColor: const Color(0xFFEAF1EC),
    appBar: AppBar(
      backgroundColor: const Color(0xFF07513C),
      foregroundColor: Colors.white,
      titleSpacing: 0,
      title: Row(
        children: [
          _ChatAvatar(
            name: name,
            path: widget.peer['profile_picture']?.toString(),
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                Text(
                  peerTyping
                      ? 'typing…'
                      : peerOnline
                      ? 'online'
                      : (widget.peer['profession'] ??
                                widget.peer['role'] ??
                                'MediHome contact')
                            .toString(),
                  style: const TextStyle(
                    fontSize: 14,
                    color: Color(0xFFD0E9DE),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
      actions: [
        IconButton(
          onPressed: () => _startCall('audio'),
          tooltip: 'Voice call',
          icon: const Icon(Icons.call_rounded),
        ),
        IconButton(
          onPressed: () => _startCall('video'),
          tooltip: 'Video call',
          icon: const Icon(Icons.videocam_rounded),
        ),
        IconButton(onPressed: load, icon: const Icon(Icons.refresh_rounded)),
      ],
    ),
    body: Column(
      children: [
        if (error != null)
          Padding(
            padding: const EdgeInsets.all(6),
            child: Text(
              error!,
              style: const TextStyle(color: Colors.red, fontSize: 13),
            ),
          ),
        Expanded(
          child: items.isEmpty
              ? const Center(
                  child: Text(
                    'Say hello to start this conversation.',
                    style: TextStyle(color: muted, fontSize: 13),
                  ),
                )
              : ListView.builder(
                  controller: scroll,
                  padding: const EdgeInsets.fromLTRB(12, 14, 12, 16),
                  itemCount: items.length,
                  itemBuilder: (c, i) {
                    final m = items[i];
                    final mine = (m['sender_id'] as num?)?.toInt() != peer;
                    return Align(
                      alignment: mine
                          ? Alignment.centerRight
                          : Alignment.centerLeft,
                      child: GestureDetector(
                        onLongPress: () => _messageMenu(m, mine),
                        child: Container(
                          constraints: BoxConstraints(
                            maxWidth: MediaQuery.sizeOf(c).width * .8,
                          ),
                          margin: const EdgeInsets.only(bottom: 7),
                          padding: const EdgeInsets.fromLTRB(12, 9, 10, 7),
                          decoration: BoxDecoration(
                            color: mine
                                ? const Color(0xFFDDF4E8)
                                : Colors.white,
                            borderRadius: BorderRadius.only(
                              topLeft: const Radius.circular(15),
                              topRight: const Radius.circular(15),
                              bottomLeft: Radius.circular(mine ? 15 : 4),
                              bottomRight: Radius.circular(mine ? 4 : 15),
                            ),
                          ),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              if (m['attachment_url'] != null &&
                                  m['unsent_at'] == null)
                                _attachmentPreview(m),
                              Align(
                                alignment: Alignment.centerLeft,
                                child: Text(
                                  m['unsent_at'] != null
                                      ? 'This message was unsent'
                                      : (m['body'] ?? '').toString(),
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: m['unsent_at'] != null
                                        ? muted
                                        : navy,
                                    height: 1.4,
                                    fontStyle: m['unsent_at'] != null
                                        ? FontStyle.italic
                                        : FontStyle.normal,
                                  ),
                                ),
                              ),
                              if (m['edited_at'] != null)
                                const Align(
                                  alignment: Alignment.centerLeft,
                                  child: Text(
                                    'edited',
                                    style: TextStyle(
                                      fontSize: 10,
                                      color: muted,
                                    ),
                                  ),
                                ),
                              if ((m['reactions'] ?? '').toString().isNotEmpty)
                                Align(
                                  alignment: Alignment.centerLeft,
                                  child: Text(
                                    (m['reactions'] ?? '')
                                        .toString()
                                        .split('|')
                                        .map((e) => e.split(':').first)
                                        .join('  '),
                                    style: const TextStyle(
                                      fontSize: 13,
                                      fontFamilyFallback: ['Noto Color Emoji'],
                                    ),
                                  ),
                                ),
                              const SizedBox(height: 4),
                              Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Text(
                                    _chatTime(m['created_at']),
                                    style: const TextStyle(
                                      fontSize: 13,
                                      color: muted,
                                    ),
                                  ),
                                  if (mine)
                                    Icon(
                                      m['read_at'] == null
                                          ? Icons.done
                                          : Icons.done_all,
                                      size: 14,
                                      color: m['read_at'] == null
                                          ? muted
                                          : const Color(0xFF1688C7),
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
        ),
        if (peerTyping)
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 5, 18, 2),
            child: Row(
              children: [
                const SizedBox(
                  width: 13,
                  height: 13,
                  child: CircularProgressIndicator(strokeWidth: 2, color: teal),
                ),
                const SizedBox(width: 9),
                Flexible(
                  child: Text(
                    '$name is typing…',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: teal,
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
          ),
        SafeArea(
          top: false,
          child: Container(
            color: const Color(0xFFF7FAF8),
            padding: const EdgeInsets.fromLTRB(8, 7, 8, 7),
            child: Row(
              children: [
                IconButton(
                  onPressed: busy ? null : _toggleVoiceRecording,
                  tooltip: recording
                      ? 'Stop and send voice message'
                      : 'Record voice message',
                  icon: Icon(
                    recording
                        ? Icons.stop_circle_rounded
                        : Icons.mic_none_rounded,
                    color: recording ? Colors.red : teal,
                  ),
                ),
                IconButton(
                  onPressed: busy ? null : _attach,
                  tooltip: 'Attach a file',
                  icon: const Icon(Icons.attach_file_rounded, color: teal),
                ),
                Expanded(
                  child: TextField(
                    controller: input,
                    onChanged: _handleTyping,
                    minLines: 1,
                    maxLines: 4,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                      hintText: 'Message',
                      filled: true,
                      fillColor: Colors.white,
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 15,
                        vertical: 11,
                      ),
                      border: OutlineInputBorder(
                        borderRadius: BorderRadius.circular(24),
                        borderSide: const BorderSide(color: Color(0xFFE1EAE5)),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 7),
                CircleAvatar(
                  radius: 23,
                  backgroundColor: teal,
                  child: IconButton(
                    onPressed: busy ? null : send,
                    icon: busy
                        ? const SizedBox(
                            width: 17,
                            height: 17,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              color: Colors.white,
                            ),
                          )
                        : const Icon(
                            Icons.send_rounded,
                            color: Colors.white,
                            size: 19,
                          ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    ),
  );
}

String _chatTime(dynamic value) {
  final d = DateTime.tryParse(value?.toString() ?? '')?.toLocal();
  if (d == null) return '';
  final now = DateTime.now();
  if (d.year == now.year && d.month == now.month && d.day == now.day)
    return d.hour.toString().padLeft(2, '0') +
        ':' +
        d.minute.toString().padLeft(2, '0');
  return d.day.toString() + '/' + d.month.toString() + '/' + d.year.toString();
}

class OrderCheckoutScreen extends StatefulWidget {
  const OrderCheckoutScreen({super.key, required this.product});
  final Map<String, dynamic> product;
  @override
  State<OrderCheckoutScreen> createState() => _OrderCheckoutScreenState();
}

class _OrderCheckoutScreenState extends State<OrderCheckoutScreen> {
  final address = TextEditingController(), note = TextEditingController();
  int quantity = 1;
  bool busy = false;
  @override
  void dispose() {
    address.dispose();
    note.dispose();
    super.dispose();
  }

  Future<void> submit() async {
    if (address.text.trim().length < 5) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Enter a complete delivery address.')),
      );
      return;
    }
    setState(() => busy = true);
    try {
      final r = await ApiService.placeOrder(
        productId: (widget.product['id'] as num).toInt(),
        quantity: quantity,
        deliveryAddress: address.text.trim(),
        customerNote: note.text.trim(),
      );
      if (!mounted) return;
      await showDialog(
        context: context,
        builder: (_) => AlertDialog(
          title: const Text('Order request sent'),
          content: Text(
            (r['message'] ?? 'Your order was sent to the pharmacy.')
                    .toString() +
                ' Order #' +
                r['orderId'].toString(),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Done'),
            ),
          ],
        ),
      );
      if (mounted) Navigator.pop(context, true);
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(apiError(e))));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext c) {
    final p = widget.product;
    final price = (p['price'] as num?)?.toDouble() ?? 0;
    final stock = (p['stock'] as num?)?.toInt() ?? 1;
    return Scaffold(
      appBar: AppBar(title: const Text('Review your order')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          Card(
            child: ListTile(
              leading: const CircleAvatar(child: Icon(Icons.medication)),
              title: Text((p['name'] ?? 'Medicine').toString()),
              subtitle: Text((p['supplier'] ?? 'MediHome partner').toString()),
              trailing: Text('KES ' + price.toStringAsFixed(2)),
            ),
          ),
          const SizedBox(height: 14),
          const Text('Quantity', style: TextStyle(fontWeight: FontWeight.bold)),
          Row(
            children: [
              IconButton(
                onPressed: quantity > 1
                    ? () => setState(() => quantity--)
                    : null,
                icon: const Icon(Icons.remove_circle_outline),
              ),
              Text(quantity.toString()),
              IconButton(
                onPressed: quantity < 10 && quantity < stock
                    ? () => setState(() => quantity++)
                    : null,
                icon: const Icon(Icons.add_circle_outline),
              ),
            ],
          ),
          Text(
            'Total: KES ' + (price * quantity).toStringAsFixed(2),
            style: const TextStyle(
              fontSize: 19,
              fontWeight: FontWeight.w800,
              color: blue,
            ),
          ),
          const SizedBox(height: 14),
          TextField(
            controller: address,
            minLines: 2,
            maxLines: 3,
            decoration: const InputDecoration(
              labelText: 'Delivery address',
              prefixIcon: Icon(Icons.location_on_outlined),
            ),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: note,
            maxLines: 2,
            decoration: const InputDecoration(
              labelText: 'Note to pharmacy (optional)',
            ),
          ),
          const SizedBox(height: 14),
          const Text(
            'The pharmacy must confirm your order first. No payment is taken at this stage.',
            style: TextStyle(color: muted, fontSize: 14),
          ),
          const SizedBox(height: 14),
          FilledButton(
            onPressed: busy ? null : submit,
            child: busy
                ? const CircularProgressIndicator()
                : const Text('Place order request'),
          ),
        ],
      ),
    );
  }
}

class OrdersScreen extends StatefulWidget {
  const OrdersScreen({super.key});
  @override
  State<OrdersScreen> createState() => _OrdersScreenState();
}

class _OrdersScreenState extends State<OrdersScreen> {
  List<Map<String, dynamic>> items = [];
  bool busy = true;
  String? error;
  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() => busy = true);
    try {
      final r = await ApiService.orders();
      if (mounted)
        setState(() {
          items = r;
          busy = false;
          error = null;
        });
    } catch (e) {
      if (mounted)
        setState(() {
          busy = false;
          error = apiError(e);
        });
    }
  }

  @override
  Widget build(BuildContext c) => Scaffold(
    appBar: AppBar(
      title: const Text('My medicine orders'),
      actions: [IconButton(onPressed: load, icon: const Icon(Icons.refresh))],
    ),
    body: busy
        ? const Center(child: CircularProgressIndicator())
        : error != null
        ? Center(child: Text(error!))
        : items.isEmpty
        ? const Center(child: Text('You have not placed any orders yet.'))
        : RefreshIndicator(
            onRefresh: load,
            child: ListView(
              padding: const EdgeInsets.all(16),
              children: items
                  .map(
                    (o) => Card(
                      child: ListTile(
                        title: Text(
                          'Order #' +
                              o['id'].toString() +
                              ' · ' +
                              (o['pharmacy_name'] ?? 'Pharmacy').toString(),
                        ),
                        subtitle: Text(
                          (o['items'] ?? 'Medicine').toString() +
                              '\\n' +
                              (o['delivery_address'] ?? '').toString() +
                              '\\n' +
                              dateLabel(o['created_at']),
                        ),
                        isThreeLine: true,
                        trailing: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Text('KES ' + (o['total_amount'] ?? 0).toString()),
                            Text(
                              (o['status'] ?? 'pending')
                                  .toString()
                                  .toUpperCase(),
                              style: const TextStyle(fontSize: 13, color: teal),
                            ),
                          ],
                        ),
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
  );
}
