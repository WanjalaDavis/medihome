import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';

import 'api_service.dart';
import 'account_deletion_panel.dart';
import 'care_screens.dart';
import 'professional_institutions_screen.dart';

const pn = Color(0xFF10243A),
    pt = Color(0xFF176B70),
    pm = Color(0xFFE7F5F0),
    pc = Color(0xFFF5F8F7),
    muted = Color(0xFF75858D);

class ProfessionalWorkspaceScreen extends StatefulWidget {
  const ProfessionalWorkspaceScreen({
    super.key,
    required this.user,
    required this.onSwitchToPatient,
  });
  final Map<String, dynamic> user;
  final VoidCallback onSwitchToPatient;
  @override
  State<ProfessionalWorkspaceScreen> createState() =>
      _ProfessionalWorkspaceScreenState();
}

class _ProfessionalWorkspaceScreenState
    extends State<ProfessionalWorkspaceScreen> {
  int tab = 0;
  final Set<int> loadedTabs = {};
  bool loading = true, busy = false;
  String? error;
  Map<String, dynamic> overview = {},
      visitData = {},
      settings = {},
      subscription = {};
  List<Map<String, dynamic>> appointments = [], visits = [], patients = [];
  String get first =>
      (widget.user['name'] ?? 'there').toString().split(' ').first;
  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final firstLoad = !loadedTabs.contains(tab);
    if (mounted && firstLoad) setState(() => loading = true);
    try {
      if (tab == 0) {
        final results = await Future.wait([
          ApiService.professionalOverview(),
          ApiService.professionalSubscription(),
        ]);
        overview = results[0];
        subscription = results[1];
      }
      if (tab == 1) appointments = await ApiService.professionalAppointments();
      if (tab == 2) {
        visitData = await ApiService.professionalHomeVisits();
        visits = List<Map<String, dynamic>>.from(visitData['requests'] ?? []);
      }
      if (tab == 3) patients = await ApiService.professionalPatients();
      if (tab == 4) settings = await ApiService.professionalSettings();
      loadedTabs.add(tab);
      if (mounted) setState(() => error = null);
    } catch (e) {
      if (mounted)
        setState(() => error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> _act(Future<void> Function() fn) async {
    setState(() => busy = true);
    try {
      await fn();
      if (mounted)
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(const SnackBar(content: Text('Updated successfully.')));
      await _load();
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    backgroundColor: pc,
    appBar: AppBar(
      backgroundColor: Colors.white,
      title: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'MediHome',
            style: TextStyle(color: pn, fontWeight: FontWeight.w900),
          ),
          Text(
            'Professional workspace',
            style: TextStyle(color: muted, fontSize: 11),
          ),
        ],
      ),
      actions: [
        IconButton(
          tooltip: 'Refresh',
          onPressed: _load,
          icon: const Icon(Icons.refresh, color: pt),
        ),
        IconButton(
          tooltip: 'Messages',
          onPressed: () => Navigator.push(
            context,
            MaterialPageRoute(builder: (_) => const MessagesScreen()),
          ),
          icon: const Icon(Icons.chat_bubble_outline, color: pt),
        ),
        IconButton(
          tooltip: 'Switch to Patient',
          onPressed: widget.onSwitchToPatient,
          icon: const Icon(Icons.swap_horiz, color: pt),
        ),
        IconButton(
          tooltip: 'Sign out',
          onPressed: () async {
            await ApiService.logout();
            if (mounted) {
              Navigator.of(context)
                  .pushNamedAndRemoveUntil('/login', (route) => false);
            }
          },
          icon: const Icon(Icons.logout_rounded, color: pt),
        ),
      ],
    ),
    body: loading
        ? const Center(child: CircularProgressIndicator(color: pt))
        : error != null
        ? Center(
            child: Padding(
              padding: const EdgeInsets.all(22),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(error!, textAlign: TextAlign.center),
                  const SizedBox(height: 12),
                  FilledButton(onPressed: _load, child: const Text('Retry')),
                ],
              ),
            ),
          )
        : RefreshIndicator(
            onRefresh: _load,
            child: IndexedStack(
              index: tab,
              children: [
                _home(),
                _appointments(),
                _visits(),
                _patients(),
                _settings(),
              ],
            ),
          ),
    bottomNavigationBar: NavigationBar(
      height: 68,
      selectedIndex: tab,
      backgroundColor: Colors.white,
      indicatorColor: pm,
      onDestinationSelected: (i) {
        setState(() => tab = i);
        _load();
      },
      destinations: const [
        NavigationDestination(
          icon: Icon(Icons.dashboard_outlined),
          label: 'Overview',
        ),
        NavigationDestination(
          icon: Icon(Icons.calendar_month_outlined),
          label: 'Appts',
        ),
        NavigationDestination(
          icon: Icon(Icons.home_work_outlined),
          label: 'Home visits',
        ),
        NavigationDestination(
          icon: Icon(Icons.people_outline),
          label: 'Patients',
        ),
        NavigationDestination(icon: Icon(Icons.tune), label: 'Availability'),
      ],
    ),
  );
  Widget _list(List<Widget> children) =>
      ListView(padding: const EdgeInsets.all(16), children: children);
  Widget _home() {
    final p = Map<String, dynamic>.from(overview['profile'] ?? {}),
        s = Map<String, dynamic>.from(overview['stats'] ?? {}),
        prefs = Map<String, dynamic>.from(overview['preferences'] ?? {});
    return _list([
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [pn, pt]),
          borderRadius: BorderRadius.circular(22),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Icon(
              Icons.medical_services,
              color: Color(0xFFB9F0DE),
              size: 30,
            ),
            const SizedBox(height: 12),
            const Text(
              'YOUR CLINICAL WORKSPACE',
              style: TextStyle(
                color: Color(0xFFB9F0DE),
                fontSize: 10,
                fontWeight: FontWeight.w900,
                letterSpacing: 1.3,
              ),
            ),
            const SizedBox(height: 7),
            Text(
              'Hello, $first',
              style: const TextStyle(
                color: Colors.white,
                fontSize: 25,
                fontWeight: FontWeight.w900,
              ),
            ),
            Text(
              '${p['profession'] ?? 'Healthcare professional'} • ${p['specialization'] ?? 'General practice'}',
              style: TextStyle(
                color: Colors.white.withValues(alpha: .85),
                fontSize: 13,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Home visits ${prefs['accepts_home_visits'] == 0 ? 'disabled' : 'enabled'}',
              style: const TextStyle(color: Colors.white, fontSize: 12),
            ),
          ],
        ),
      ),
      const SizedBox(height: 18),
      const Text(
        'Activity overview',
        style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: pn),
      ),
      GridView.count(
        shrinkWrap: true,
        physics: const NeverScrollableScrollPhysics(),
        crossAxisCount: 2,
        childAspectRatio: 1.8,
        crossAxisSpacing: 10,
        mainAxisSpacing: 10,
        children: [
          _metric('Appointments', s['appointments']),
          _metric('Pending appointments', s['pendingAppointments']),
          _metric('Available home visits', s['availableVisits']),
          _metric('Active home visits', s['activeVisits']),
          _metric('Authorised patients', s['authorisedPatients']),
          _metric('Total home visits', s['homeVisits']),
        ],
      ),
      const SizedBox(height: 18),
      _subscriptionCard(),
      const SizedBox(height: 18),
      const Text(
        'Professional tools',
        style: TextStyle(fontSize: 17, fontWeight: FontWeight.w900, color: pn),
      ),
      _jump(
        Icons.calendar_month,
        'Appointment management',
        'Confirm, decline or complete bookings',
        1,
      ),
      _jump(
        Icons.home_work,
        'Home visit management',
        'Accept requests and track visit progress',
        2,
      ),
      _jump(
        Icons.folder_shared,
        'Patient records and reports',
        'View records only with active patient consent',
        3,
      ),
      _jump(
        Icons.schedule,
        'Availability and services',
        'Working hours, service area and fees',
        4,
      ),
      ListTile(
        contentPadding: EdgeInsets.zero,
        leading: const CircleAvatar(
          backgroundColor: pm,
          child: Icon(Icons.apartment_outlined, color: pt),
        ),
        title: const Text(
          'My institutions',
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.w800,
            color: pn,
          ),
        ),
        subtitle: const Text(
          'View memberships, accept invitations or apply to join',
          style: TextStyle(fontSize: 11, color: muted),
        ),
        trailing: const Icon(Icons.chevron_right),
        onTap: () => Navigator.push(
          context,
          MaterialPageRoute(
            builder: (_) => const ProfessionalInstitutionsScreen(),
          ),
        ),
      ),
    ]);
  }

  Future<void> _upgradePlan(Map<String, dynamic> plan) async {
    if (subscription['mpesaEnabled'] != true) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'M-Pesa checkout is not enabled yet. The administrator must configure Daraja and the public callback first.',
          ),
        ),
      );
      return;
    }
    final phone = TextEditingController();
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text('Upgrade to ${plan['name']}'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'KES ${plan['monthly_price']} for one month. Enter the M-Pesa number to receive the payment prompt.',
            ),
            const SizedBox(height: 12),
            TextField(
              controller: phone,
              keyboardType: TextInputType.phone,
              decoration: const InputDecoration(
                labelText: 'M-Pesa phone number',
                hintText: '07XXXXXXXX',
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Your plan changes automatically after Safaricom confirms successful payment. No administrator approval is required.',
              style: TextStyle(fontSize: 11, color: muted),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Pay with M-Pesa'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await _act(
      () => ApiService.checkoutProfessionalPlan(
        planCode: plan['code'].toString(),
        phoneNumber: phone.text.trim(),
      ),
    );
  }

  Widget _subscriptionCard() {
    final current = Map<String, dynamic>.from(
      subscription['subscription'] ?? {},
    );
    final plans = List<Map<String, dynamic>>.from(subscription['plans'] ?? []);
    final payments = List<Map<String, dynamic>>.from(
      subscription['paymentHistory'] ?? [],
    );
    final currentCode = current['code']?.toString();
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(17),
        border: Border.all(color: const Color(0xFFE5ECE9)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.workspace_premium_outlined, color: pt),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'Professional plan',
                  style: TextStyle(fontWeight: FontWeight.w900, color: pn),
                ),
              ),
              Text(
                (current['status'] ?? 'active').toString().toUpperCase(),
                style: const TextStyle(
                  color: pt,
                  fontSize: 10,
                  fontWeight: FontWeight.w900,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            (current['name'] ?? 'Basic').toString(),
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w900,
              color: pn,
            ),
          ),
          Text(
            (current['description'] ?? 'Your current professional plan')
                .toString(),
            style: const TextStyle(color: muted, fontSize: 12),
          ),
          if (current['monthly_price'] != null)
            Padding(
              padding: const EdgeInsets.only(top: 5),
              child: Text(
                'KES ${current['monthly_price']} / month',
                style: const TextStyle(color: pt, fontWeight: FontWeight.w800),
              ),
            ),
          const Divider(height: 22),
          const Text(
            'Available upgrades',
            style: TextStyle(fontWeight: FontWeight.w900, color: pn),
          ),
          for (final plan in plans.where(
            (p) =>
                p['code'] != currentCode &&
                ['advanced', 'premium'].contains(p['code']),
          ))
            ListTile(
              contentPadding: EdgeInsets.zero,
              title: Text(
                (plan['name'] ?? '').toString(),
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
              subtitle: Text(
                '${plan['description'] ?? ''}\nKES ${plan['monthly_price'] ?? 'Contact us'} / month',
                style: const TextStyle(fontSize: 11, color: muted),
              ),
              trailing: FilledButton(
                onPressed: busy ? null : () => _upgradePlan(plan),
                child: const Text('Upgrade'),
              ),
            ),
          if (payments.isNotEmpty) ...[
            const Divider(height: 18),
            const Text(
              'Payment history',
              style: TextStyle(fontWeight: FontWeight.w900, color: pn),
            ),
            for (final payment in payments.take(4))
              ListTile(
                contentPadding: EdgeInsets.zero,
                dense: true,
                title: Text(
                  '${payment['plan_name'] ?? 'Plan'} • KES ${payment['amount'] ?? ''}',
                ),
                subtitle: Text(
                  '${_date(payment['created_at'])}${payment['mpesa_receipt_number'] == null ? '' : ' • ${payment['mpesa_receipt_number']}'}',
                ),
                trailing: Text(
                  (payment['status'] ?? '').toString().toUpperCase(),
                  style: const TextStyle(
                    color: pt,
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
          ],
          const Text(
            'Paid plans activate automatically after M-Pesa confirms payment. If payment is cancelled or fails, your current plan remains active.',
            style: TextStyle(color: muted, fontSize: 11),
          ),
        ],
      ),
    );
  }

  Widget _metric(String label, dynamic value) => Container(
    padding: const EdgeInsets.all(13),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(15),
      border: Border.all(color: const Color(0xFFE5ECE9)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Text(
          '${value ?? 0}',
          style: const TextStyle(
            fontSize: 23,
            fontWeight: FontWeight.w900,
            color: pt,
          ),
        ),
        Text(
          label,
          style: const TextStyle(
            fontSize: 11,
            color: muted,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    ),
  );
  Widget _jump(IconData icon, String title, String sub, int index) => ListTile(
    contentPadding: EdgeInsets.zero,
    leading: CircleAvatar(
      backgroundColor: pm,
      child: Icon(icon, color: pt),
    ),
    title: Text(
      title,
      style: const TextStyle(
        fontSize: 13,
        fontWeight: FontWeight.w800,
        color: pn,
      ),
    ),
    subtitle: Text(sub, style: const TextStyle(fontSize: 11, color: muted)),
    trailing: const Icon(Icons.chevron_right),
    onTap: () {
      setState(() => tab = index);
      _load();
    },
  );
  Widget _appointments() => _list([
    const Text(
      'Appointment requests',
      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: pn),
    ),
    if (appointments.isEmpty) _empty('No appointments yet'),
    ...appointments.map((a) {
      final status = '${a['status'] ?? 'pending'}';
      return _card(
        (a['patient_name'] ?? 'Patient').toString(),
        '${_date(a['appointment_at'])}\n${a['reason'] ?? ''}',
        status,
        [
          if (status == 'pending')
            _btn(
              'Confirm',
              () => _act(
                () => ApiService.professionalAppointmentAction(
                  (a['id'] as num).toInt(),
                  'confirm',
                ),
              ),
            ),
          if (status == 'pending')
            _btn(
              'Decline',
              () => _act(
                () => ApiService.professionalAppointmentAction(
                  (a['id'] as num).toInt(),
                  'decline',
                ),
              ),
              danger: true,
            ),
          if (status == 'confirmed')
            _btn(
              'Complete',
              () => _act(
                () => ApiService.professionalAppointmentAction(
                  (a['id'] as num).toInt(),
                  'complete',
                ),
              ),
            ),
        ],
      );
    }),
  ]);
  Widget _visits() => _list([
    const Text(
      'Home visit requests',
      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: pn),
    ),
    if (visits.isEmpty) _empty('No matching home visits'),
    ...visits.map((v) {
      final status = '${v['status'] ?? 'pending'}';
      final id = (v['id'] as num).toInt();
      return _card(
        (v['patient_name'] ?? 'Patient').toString(),
        '${v['profession_needed'] ?? ''} • ${_date(v['preferred_at'])}\n${v['service_description'] ?? ''}\n${v['address'] ?? ''}',
        status,
        [
          if ((status == 'pending' && v['provider_user_id'] == null) ||
              status == 'matched')
            _btn(
              'Accept visit',
              () => _act(() => ApiService.acceptProfessionalVisit(id)),
            ),
          if (status == 'accepted')
            _btn(
              'Start visit',
              () => _act(() => ApiService.professionalVisitAction(id, 'start')),
            ),
          if (status == 'in_progress')
            _btn(
              'Complete visit',
              () => _act(
                () => ApiService.professionalVisitAction(id, 'complete'),
              ),
            ),
        ],
      );
    }),
  ]);
  Widget _patients() => _list([
    const Text(
      'Authorised patients',
      style: TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: pn),
    ),
    const Text(
      'Only patients who have granted you active access appear here.',
      style: TextStyle(color: muted, fontSize: 12),
    ),
    if (patients.isEmpty) _empty('No patients have shared records with you'),
    ...patients.map(
      (p) => Card(
        color: Colors.white,
        elevation: 0,
        child: ListTile(
          leading: const CircleAvatar(
            backgroundColor: pm,
            child: Icon(Icons.person, color: pt),
          ),
          title: Text((p['full_name'] ?? 'Patient').toString()),
          subtitle: Text(
            '${p['record_count'] ?? 0} reports • Access until ${_date(p['expires_at'])}',
          ),
          trailing: const Icon(Icons.chevron_right),
          onTap: () => _openPatient(p),
        ),
      ),
    ),
  ]);
  Future<void> _openPatient(Map<String, dynamic> p) async {
    final id = (p['id'] as num).toInt();
    try {
      final d = await ApiService.professionalPatientRecords(id);
      if (!mounted) return;
      final records = List<Map<String, dynamic>>.from(d['records'] ?? []),
          docs = List<Map<String, dynamic>>.from(d['documents'] ?? []);
      await showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        showDragHandle: true,
        builder: (ctx) => SafeArea(
          child: SizedBox(
            height: MediaQuery.of(ctx).size.height * .78,
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    (d['patient'] as Map)['full_name'].toString(),
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                      color: pn,
                    ),
                  ),
                  const Text(
                    'Shared medical history',
                    style: TextStyle(color: muted),
                  ),
                  Wrap(
                    spacing: 8,
                    children: [
                      FilledButton.icon(
                        onPressed: () => _clinicalForm(id, false),
                        icon: const Icon(Icons.note_add),
                        label: const Text('Add report'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => _clinicalForm(id, true),
                        icon: const Icon(Icons.medication),
                        label: const Text('Prescription'),
                      ),
                    ],
                  ),
                  const Divider(),
                  Expanded(
                    child: ListView(
                      children: [
                        const Text(
                          'Clinical reports',
                          style: TextStyle(fontWeight: FontWeight.w900),
                        ),
                        if (records.isEmpty)
                          const Text('No reports available.'),
                        ...records.map(
                          (r) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text('${r['title'] ?? 'Clinical report'}'),
                            subtitle: Text(
                              '${r['record_type'] ?? ''} • ${_date(r['created_at'])}\n${r['diagnosis'] ?? ''}\n${r['clinical_notes'] ?? ''}',
                            ),
                          ),
                        ),
                        const Text(
                          'Documents',
                          style: TextStyle(fontWeight: FontWeight.w900),
                        ),
                        if (docs.isEmpty)
                          const Text('No shared documents available.'),
                        ...docs.map(
                          (x) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            leading: const Icon(Icons.description),
                            title: Text(
                              '${x['title'] ?? x['original_name'] ?? 'Document'}',
                            ),
                            subtitle: Text(
                              '${x['category'] ?? ''} • ${_date(x['created_at'])}',
                            ),
                            trailing: const Icon(Icons.download_outlined),
                            onTap: () async {
                              try {
                                await ApiService.downloadProfessionalDocument(
                                  patientId: id,
                                  documentId: (x['id'] as num).toInt(),
                                  filename:
                                      (x['original_name'] ?? 'medical-document')
                                          .toString(),
                                  mimeType:
                                      (x['mime_type'] ??
                                              'application/octet-stream')
                                          .toString(),
                                );
                              } catch (e) {
                                if (mounted)
                                  ScaffoldMessenger.of(context).showSnackBar(
                                    SnackBar(
                                      content: Text(
                                        e.toString().replaceFirst(
                                          'Exception: ',
                                          '',
                                        ),
                                      ),
                                    ),
                                  );
                              }
                            },
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    }
  }

  Future<void> _clinicalForm(int id, bool prescription) async {
    final labels = prescription
        ? [
            'Medicine name',
            'Strength',
            'Dosage',
            'Frequency',
            'Duration',
            'Quantity',
            'Refills',
            'Diagnosis / instructions',
          ]
        : [
            'Report title',
            'Diagnosis',
            'Clinical notes (at least 10 characters)',
            'Treatment plan',
          ];
    final c = List.generate(labels.length, (_) => TextEditingController());
    final values = await showDialog<List<String>>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          prescription ? 'Issue prescription' : 'Add clinical report',
        ),
        content: SizedBox(
          width: 360,
          child: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                for (var i = 0; i < labels.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: TextField(
                      controller: c[i],
                      maxLines: !prescription && i == 2 ? 3 : 1,
                      keyboardType: prescription && (i == 5 || i == 6)
                          ? TextInputType.number
                          : TextInputType.text,
                      decoration: InputDecoration(labelText: labels[i]),
                    ),
                  ),
              ],
            ),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () =>
                Navigator.pop(ctx, c.map((x) => x.text.trim()).toList()),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    if (values == null) {
      for (final x in c) {
        x.dispose();
      }
      return;
    }
    try {
      if (prescription) {
        await ApiService.createProfessionalPrescription(id, {
          'medicineName': values[0],
          'strength': values[1],
          'dosage': values[2],
          'frequency': values[3],
          'duration': values[4],
          'quantity': int.tryParse(values[5]) ?? 0,
          'refills': int.tryParse(values[6]) ?? 0,
          'diagnosis': values[7],
        });
      } else {
        await ApiService.createProfessionalRecord(id, {
          'recordType': 'consultation',
          'title': values[0],
          'diagnosis': values[1],
          'notes': values[2],
          'treatmentPlan': values[3],
        });
      }
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Saved to the patient record.')),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      for (final x in c) {
        x.dispose();
      }
    }
  }

  Widget _settings() => _AvailabilityPanel(
    initial: Map<String, dynamic>.from(settings['preferences'] ?? {}),
    onSave: (data) => _act(() => ApiService.saveProfessionalSettings(data)),
  );
  Widget _card(
    String title,
    String subtitle,
    String status,
    List<Widget> actions,
  ) => Container(
    margin: const EdgeInsets.only(bottom: 10),
    padding: const EdgeInsets.all(14),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(15),
      border: Border.all(color: const Color(0xFFE5ECE9)),
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                title,
                style: const TextStyle(fontWeight: FontWeight.w900, color: pn),
              ),
            ),
            Text(
              status.replaceAll('_', ' '),
              style: const TextStyle(
                color: pt,
                fontSize: 10,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
        const SizedBox(height: 7),
        Text(
          subtitle,
          style: const TextStyle(color: muted, fontSize: 12, height: 1.4),
        ),
        if (actions.isNotEmpty) Wrap(spacing: 8, children: actions),
      ],
    ),
  );
  Widget _btn(String label, VoidCallback tap, {bool danger = false}) =>
      OutlinedButton(
        onPressed: busy ? null : tap,
        style: OutlinedButton.styleFrom(
          foregroundColor: danger ? Colors.red : pt,
          visualDensity: VisualDensity.compact,
        ),
        child: Text(label),
      );
  Widget _empty(String text) => Padding(
    padding: const EdgeInsets.all(36),
    child: Center(
      child: Text(text, style: const TextStyle(color: muted)),
    ),
  );
  String _date(dynamic v) {
    if (v == null) return 'Not set';
    final d = DateTime.tryParse(v.toString());
    return d == null ? v.toString() : d.toLocal().toString().substring(0, 16);
  }
}

class _AvailabilityPanel extends StatefulWidget {
  const _AvailabilityPanel({required this.initial, required this.onSave});
  final Map<String, dynamic> initial;
  final Future<void> Function(Map<String, dynamic>) onSave;
  @override
  State<_AvailabilityPanel> createState() => _AvailabilityPanelState();
}

class _AvailabilityPanelState extends State<_AvailabilityPanel> {
  late final county = TextEditingController(
    text: '${widget.initial['county'] ?? ''}',
  );
  late final town = TextEditingController(
    text: '${widget.initial['town'] ?? ''}',
  );
  late final latitude = TextEditingController(
    text: '${widget.initial['base_latitude'] ?? ''}',
  );
  late final longitude = TextEditingController(
    text: '${widget.initial['base_longitude'] ?? ''}',
  );
  late final travelFee = TextEditingController(
    text: '${widget.initial['travel_fee_per_km'] ?? 0}',
  );
  late final radius = TextEditingController(
    text: '${widget.initial['service_radius_km'] ?? 15}',
  );
  late final start = TextEditingController(
    text: '${widget.initial['start_time'] ?? '08:00'}'.substring(0, 5),
  );
  late final end = TextEditingController(
    text: '${widget.initial['end_time'] ?? '17:00'}'.substring(0, 5),
  );
  late final homeFee = TextEditingController(
    text: '${widget.initial['home_visit_fee'] ?? ''}',
  );
  late final consultFee = TextEditingController(
    text: '${widget.initial['consultation_fee'] ?? ''}',
  );
  late final languages = TextEditingController(
    text: '${widget.initial['languages'] ?? ''}',
  );
  late final bio = TextEditingController(
    text: '${widget.initial['professional_bio'] ?? ''}',
  );
  late final services = TextEditingController(
    text: _parse(widget.initial['service_catalog']),
  );
  late bool home = widget.initial['accepts_home_visits'] != 0,
      online = widget.initial['accepts_online'] == 1;
  late List<String> days = _parseDays(widget.initial['available_days']);
  Future<void> _useCurrentLocation() async {
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        throw Exception('Turn on your phone GPS/location services first.');
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        throw Exception(
          'Allow MediHome location permission to set your service GPS location.',
        );
      }
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
        ),
      );
      if (!mounted) return;
      setState(() {
        latitude.text = position.latitude.toStringAsFixed(7);
        longitude.text = position.longitude.toStringAsFixed(7);
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Your GPS service location has been captured. Save availability to apply it.',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
      );
    }
  }

  Future<void> _pickTime(TextEditingController controller) async {
    final parts = controller.text.split(':');
    final initial = TimeOfDay(
      hour: int.tryParse(parts.first) ?? 8,
      minute: parts.length > 1 ? (int.tryParse(parts[1]) ?? 0) : 0,
    );
    final picked = await showTimePicker(context: context, initialTime: initial);
    if (picked != null) {
      controller.text =
          '${picked.hour.toString().padLeft(2, '0')}:${picked.minute.toString().padLeft(2, '0')}';
    }
  }

  String _parse(dynamic v) {
    try {
      final x = v is String ? jsonDecode(v) : v;
      return x is List ? x.join(', ') : '';
    } catch (_) {
      return '';
    }
  }

  List<String> _parseDays(dynamic v) {
    try {
      final x = v is String ? jsonDecode(v) : v;
      if (x is List) return List<String>.from(x);
    } catch (_) {}
    return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  }

  @override
  void dispose() {
    for (final c in [
      county,
      town,
      latitude,
      longitude,
      travelFee,
      radius,
      start,
      end,
      homeFee,
      consultFee,
      languages,
      bio,
      services,
    ]) {
      c.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ListView(
    padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
    children: [
      Container(
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [Color(0xFF10243A), Color(0xFF176B70)],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(22),
          boxShadow: [
            BoxShadow(
              color: const Color(0xFF176B70).withValues(alpha: .16),
              blurRadius: 20,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: Colors.white.withValues(alpha: .14),
                borderRadius: BorderRadius.circular(14),
              ),
              child: const Icon(
                Icons.calendar_month_rounded,
                color: Colors.white,
                size: 24,
              ),
            ),
            const SizedBox(height: 14),
            const Text(
              'YOUR PROFESSIONAL PROFILE',
              style: TextStyle(
                color: Color(0xFFB9F0DE),
                fontSize: 10,
                fontWeight: FontWeight.w900,
                letterSpacing: 1.3,
              ),
            ),
            const SizedBox(height: 5),
            const Text(
              'Availability & services',
              style: TextStyle(
                color: Colors.white,
                fontSize: 23,
                fontWeight: FontWeight.w900,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Manage where, when and how patients can book your care.',
              style: TextStyle(
                color: Colors.white.withValues(alpha: .86),
                fontSize: 12,
                height: 1.45,
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 16),
      _section(
        icon: Icons.location_on_outlined,
        title: 'Service location',
        subtitle: 'Set your operating area and the GPS point used for distance matching.',
        children: [
          _field(county, 'County'),
          _field(town, 'Town / service area'),
          Container(
            padding: const EdgeInsets.all(13),
            decoration: BoxDecoration(
              color: const Color(0xFFF0F7F6),
              borderRadius: BorderRadius.circular(15),
              border: Border.all(color: const Color(0xFFDCEBE7)),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(
                  children: [
                    Icon(Icons.my_location_rounded, color: pt, size: 19),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'GPS base location',
                        style: TextStyle(
                          color: pn,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 5),
                const Text(
                  'Capture your current position or enter coordinates manually.',
                  style: TextStyle(color: muted, fontSize: 11, height: 1.4),
                ),
                const SizedBox(height: 10),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      backgroundColor: pt,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(vertical: 13),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(12),
                      ),
                    ),
                    onPressed: _useCurrentLocation,
                    icon: const Icon(Icons.gps_fixed_rounded, size: 18),
                    label: const Text('Capture current GPS location'),
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(child: _field(latitude, 'Latitude', number: true)),
                    const SizedBox(width: 9),
                    Expanded(
                      child: _field(longitude, 'Longitude', number: true),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          _field(radius, 'Maximum service radius (km)', number: true),
          _field(travelFee, 'Travel fee per kilometre (KES)', number: true),
        ],
      ),
      _section(
        icon: Icons.schedule_rounded,
        title: 'Working hours',
        subtitle:
            'Choose the hours patients can request appointments and visits.',
        children: [
          Row(
            children: [
              Expanded(
                child: _timeTile('Starts at', start, Icons.wb_sunny_outlined),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: _timeTile('Ends at', end, Icons.nights_stay_outlined),
              ),
            ],
          ),
          const SizedBox(height: 8),
          const Text(
            'Days you are available',
            style: TextStyle(
              color: pn,
              fontWeight: FontWeight.w800,
              fontSize: 12,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 7,
            runSpacing: 7,
            children:
                [
                      'Monday',
                      'Tuesday',
                      'Wednesday',
                      'Thursday',
                      'Friday',
                      'Saturday',
                      'Sunday',
                    ]
                    .map(
                      (d) => FilterChip(
                        showCheckmark: true,
                        label: Text(d.substring(0, 3)),
                        selected: days.contains(d),
                        onSelected: (v) => setState(() {
                          if (v) {
                            if (!days.contains(d)) days.add(d);
                          } else {
                            days.remove(d);
                          }
                        }),
                        selectedColor: const Color(0xFFDDF2EB),
                        backgroundColor: const Color(0xFFF7FAF9),
                        side: BorderSide(
                          color: days.contains(d)
                              ? pt
                              : const Color(0xFFE3EBE8),
                        ),
                        labelStyle: TextStyle(
                          color: days.contains(d) ? pt : pn,
                          fontWeight: FontWeight.w800,
                          fontSize: 11,
                        ),
                      ),
                    )
                    .toList(),
          ),
        ],
      ),
      _section(
        icon: Icons.medical_services_outlined,
        title: 'Services & consultation fees',
        subtitle: 'Tell patients what you offer and the charges to expect.',
        children: [
          _field(homeFee, 'Home visit fee (KES)', number: true),
          _field(consultFee, 'Online consultation fee (KES)', number: true),
          _field(services, 'Services offered (separate with commas)'),
          _field(languages, 'Languages spoken'),
          _field(bio, 'Professional introduction', lines: 3),
        ],
      ),
      _section(
        icon: Icons.toggle_on_outlined,
        title: 'Booking preferences',
        subtitle:
            'Control the types of care requests you are willing to receive.',
        children: [
          _switchTile(
            icon: Icons.home_work_outlined,
            title: 'Home visits',
            subtitle: 'Allow patients to request care at their location.',
            value: home,
            onChanged: (v) => setState(() => home = v),
          ),
          const Divider(height: 1, color: Color(0xFFEAF0EE)),
          _switchTile(
            icon: Icons.video_call_outlined,
            title: 'Online consultations',
            subtitle: 'Allow patients to book remote consultations.',
            value: online,
            onChanged: (v) => setState(() => online = v),
          ),
        ],
      ),
      const SizedBox(height: 4),
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: const Color(0xFFFFF8E9),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFF2E4C3)),
        ),
        child: const Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              Icons.info_outline_rounded,
              color: Color(0xFF9B6A18),
              size: 19,
            ),
            SizedBox(width: 9),
            Expanded(
              child: Text(
                'Remember to save your changes. Your updated availability will be used for new patient bookings.',
                style: TextStyle(
                  color: Color(0xFF75551F),
                  fontSize: 11,
                  height: 1.45,
                ),
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 14),
      SizedBox(
        width: double.infinity,
        child: FilledButton.icon(
          style: FilledButton.styleFrom(
            backgroundColor: const Color(0xFF176B70),
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 16),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
            textStyle: const TextStyle(
              fontWeight: FontWeight.w900,
              fontSize: 14,
            ),
          ),
          onPressed: () => widget.onSave({
            'county': county.text,
            'town': town.text,
            'baseLatitude': latitude.text.trim().isEmpty
                ? null
                : double.tryParse(latitude.text.trim()),
            'baseLongitude': longitude.text.trim().isEmpty
                ? null
                : double.tryParse(longitude.text.trim()),
            'travelFeePerKm': double.tryParse(travelFee.text) ?? 0,
            'serviceRadiusKm': int.tryParse(radius.text) ?? 15,
            'startTime': start.text,
            'endTime': end.text,
            'homeVisitFee': homeFee.text,
            'consultationFee': consultFee.text,
            'availableDays': days,
            'services': services.text
                .split(',')
                .map((x) => x.trim())
                .where((x) => x.isNotEmpty)
                .toList(),
            'languages': languages.text,
            'bio': bio.text,
            'acceptsHomeVisits': home,
            'acceptsOnline': online,
          }),
          icon: const Icon(Icons.save_rounded),
          label: const Text('Save availability settings'),
        ),
      ),
      const SizedBox(height: 20),
      const AccountDeletionPanel(),
    ],
  );

  Widget _section({
    required IconData icon,
    required String title,
    required String subtitle,
    required List<Widget> children,
  }) => Container(
    margin: const EdgeInsets.only(bottom: 13),
    padding: const EdgeInsets.all(15),
    decoration: BoxDecoration(
      color: Colors.white,
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: const Color(0xFFE5ECE9)),
      boxShadow: [
        BoxShadow(
          color: const Color(0xFF10243A).withValues(alpha: .035),
          blurRadius: 14,
          offset: const Offset(0, 5),
        ),
      ],
    ),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Container(
              padding: const EdgeInsets.all(9),
              decoration: BoxDecoration(
                color: const Color(0xFFE7F5F0),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: pt, size: 20),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      color: pn,
                      fontSize: 14,
                      fontWeight: FontWeight.w900,
                    ),
                  ),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      color: muted,
                      fontSize: 10,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
        const SizedBox(height: 15),
        ...children,
      ],
    ),
  );

  Widget _timeTile(
    String label,
    TextEditingController controller,
    IconData icon,
  ) => InkWell(
    borderRadius: BorderRadius.circular(13),
    onTap: () => _pickTime(controller),
    child: Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: const Color(0xFFF6F9F8),
        borderRadius: BorderRadius.circular(13),
        border: Border.all(color: const Color(0xFFE4ECE9)),
      ),
      child: Row(
        children: [
          Icon(icon, color: pt, size: 18),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(color: muted, fontSize: 10)),
                Text(
                  controller.text,
                  style: const TextStyle(
                    color: pn,
                    fontWeight: FontWeight.w900,
                    fontSize: 14,
                  ),
                ),
              ],
            ),
          ),
          const Icon(Icons.edit_outlined, color: muted, size: 15),
        ],
      ),
    ),
  );

  Widget _switchTile({
    required IconData icon,
    required String title,
    required String subtitle,
    required bool value,
    required ValueChanged<bool> onChanged,
  }) => SwitchListTile(
    contentPadding: EdgeInsets.zero,
    activeThumbColor: pt,
    secondary: Icon(icon, color: pt),
    title: Text(
      title,
      style: const TextStyle(
        color: pn,
        fontSize: 13,
        fontWeight: FontWeight.w800,
      ),
    ),
    subtitle: Text(
      subtitle,
      style: const TextStyle(color: muted, fontSize: 10),
    ),
    value: value,
    onChanged: onChanged,
  );
  Widget _field(
    TextEditingController c,
    String label, {
    bool number = false,
    int lines = 1,
  }) => Padding(
    padding: const EdgeInsets.only(bottom: 10),
    child: TextField(
      controller: c,
      maxLines: lines,
      keyboardType: number ? TextInputType.number : TextInputType.text,
      decoration: InputDecoration(
        labelText: label,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
  );
}
