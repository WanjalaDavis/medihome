import 'package:flutter/material.dart';

import 'api_service.dart';

const fn = Color(0xFF10243A),
    ft = Color(0xFF176B70),
    fm = Color(0xFF75858D),
    fl = Color(0xFFE5ECE9);

class FacilityDirectoryScreen extends StatefulWidget {
  const FacilityDirectoryScreen({super.key, required this.data});
  final Map<String, dynamic> data;
  @override
  State<FacilityDirectoryScreen> createState() =>
      _FacilityDirectoryScreenState();
}

class _FacilityDirectoryScreenState extends State<FacilityDirectoryScreen> {
  bool sending = false;
  List<Map<String, dynamic>> get facilities =>
      (widget.data['institutions'] as List? ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();
  List<Map<String, dynamic>> get allServices =>
      (widget.data['services'] as List? ?? [])
          .whereType<Map>()
          .map((e) => Map<String, dynamic>.from(e))
          .toList();

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Container(
        margin: const EdgeInsets.only(bottom: 16),
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [fn, Color(0xFF155B61)]),
          borderRadius: BorderRadius.circular(20),
        ),
        child: const Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(
              Icons.local_hospital_rounded,
              color: Color(0xFFB9F0DE),
              size: 27,
            ),
            SizedBox(height: 10),
            Text(
              'Find a hospital or clinic',
              style: TextStyle(
                color: Colors.white,
                fontSize: 19,
                fontWeight: FontWeight.w900,
              ),
            ),
            SizedBox(height: 5),
            Text(
              'View hospital contacts and location, explore its services, then send a request directly to the facility.',
              style: TextStyle(
                color: Colors.white70,
                fontSize: 13,
                height: 1.45,
              ),
            ),
          ],
        ),
      ),
      if (facilities.isEmpty)
        const Padding(
          padding: EdgeInsets.all(22),
          child: Center(
            child: Text(
              'No approved hospitals are listed yet.',
              style: TextStyle(color: fm),
            ),
          ),
        ),
      for (final f in facilities) _card(f),
    ],
  );

  Widget _card(Map<String, dynamic> f) {
    final id = (f['id'] as num?)?.toInt();
    final services = allServices
        .where((s) => (s['institution_id'] as num?)?.toInt() == id)
        .toList();
    return Container(
      margin: const EdgeInsets.only(bottom: 13),
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(17),
        border: Border.all(color: fl),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: const Color(0xFFE7F5F0),
                  borderRadius: BorderRadius.circular(13),
                ),
                child: const Icon(Icons.local_hospital_rounded, color: ft),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      (f['name'] ?? 'Healthcare facility').toString(),
                      style: const TextStyle(
                        color: fn,
                        fontSize: 16,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    Text(
                      (f['institution_type'] ?? 'Healthcare facility')
                          .toString(),
                      style: const TextStyle(color: fm, fontSize: 12),
                    ),
                  ],
                ),
              ),
              Text(
                '${services.length} services',
                style: const TextStyle(
                  color: ft,
                  fontSize: 11,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
          const SizedBox(height: 13),
          if ((f['phone'] ?? '').toString().isNotEmpty)
            _info(Icons.phone_outlined, f['phone'].toString()),
          if ((f['address'] ?? '').toString().isNotEmpty)
            _info(Icons.location_on_outlined, f['address'].toString()),
          if ((f['email'] ?? '').toString().isNotEmpty)
            _info(Icons.email_outlined, f['email'].toString()),
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: services.isEmpty
                  ? null
                  : () => _showServices(f, services),
              style: FilledButton.styleFrom(backgroundColor: ft),
              icon: const Icon(Icons.medical_services_outlined),
              label: const Text('View services'),
            ),
          ),
        ],
      ),
    );
  }

  Widget _info(IconData icon, String value) => Padding(
    padding: const EdgeInsets.only(bottom: 6),
    child: Row(
      children: [
        Icon(icon, size: 16, color: fm),
        const SizedBox(width: 8),
        Expanded(
          child: Text(value, style: const TextStyle(color: fm, fontSize: 12)),
        ),
      ],
    ),
  );

  void _showServices(
    Map<String, dynamic> facility,
    List<Map<String, dynamic>> services,
  ) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: SizedBox(
          height: MediaQuery.of(ctx).size.height * .75,
          child: Column(
            children: [
              Padding(
                padding: const EdgeInsets.all(17),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        '${facility['name']} services',
                        style: const TextStyle(
                          color: fn,
                          fontSize: 17,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(ctx),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
              ),
              Expanded(
                child: ListView.builder(
                  itemCount: services.length,
                  itemBuilder: (_, i) {
                    final s = services[i];
                    final price = s['price'];
                    return Card(
                      margin: const EdgeInsets.fromLTRB(13, 4, 13, 7),
                      child: Padding(
                        padding: const EdgeInsets.all(13),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              (s['name'] ?? 'Healthcare service').toString(),
                              style: const TextStyle(
                                color: fn,
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                            if ((s['category'] ?? '').toString().isNotEmpty)
                              Text(
                                s['category'].toString(),
                                style: const TextStyle(color: ft, fontSize: 11),
                              ),
                            if ((s['description'] ?? '').toString().isNotEmpty)
                              Padding(
                                padding: const EdgeInsets.only(top: 5),
                                child: Text(
                                  s['description'].toString(),
                                  style: const TextStyle(
                                    color: fm,
                                    fontSize: 12,
                                  ),
                                ),
                              ),
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    price == null
                                        ? 'Contact hospital for price'
                                        : 'KES $price',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 12,
                                    ),
                                  ),
                                ),
                                FilledButton(
                                  onPressed: sending
                                      ? null
                                      : () {
                                          Navigator.pop(ctx);
                                          _request(facility, s);
                                        },
                                  style: FilledButton.styleFrom(
                                    backgroundColor: ft,
                                  ),
                                  child: const Text('Request service'),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _request(
    Map<String, dynamic> facility,
    Map<String, dynamic> service,
  ) async {
    final reason = TextEditingController(
      text: 'I would like to request ${service['name']}.',
    );
    DateTime? date;
    TimeOfDay? time;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, refresh) => AlertDialog(
          title: const Text('Request hospital service'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${facility['name']} • ${service['name']}',
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    fontSize: 13,
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: () async {
                    final v = await showDatePicker(
                      context: ctx,
                      firstDate: DateTime.now(),
                      lastDate: DateTime.now().add(const Duration(days: 365)),
                      initialDate: date ?? DateTime.now(),
                    );
                    if (v != null) refresh(() => date = v);
                  },
                  icon: const Icon(Icons.calendar_month),
                  label: Text(
                    date == null
                        ? 'Choose date'
                        : '${date!.day}/${date!.month}/${date!.year}',
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: () async {
                    final v = await showTimePicker(
                      context: ctx,
                      initialTime: time ?? TimeOfDay.now(),
                    );
                    if (v != null) refresh(() => time = v);
                  },
                  icon: const Icon(Icons.schedule),
                  label: Text(time == null ? 'Choose time' : time!.format(ctx)),
                ),
                TextField(
                  controller: reason,
                  minLines: 2,
                  maxLines: 4,
                  decoration: const InputDecoration(
                    labelText: 'What do you need?',
                    border: OutlineInputBorder(),
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Send request'),
            ),
          ],
        ),
      ),
    );
    if (ok != true) {
      reason.dispose();
      return;
    }
    if (date == null || time == null || reason.text.trim().length < 5) {
      reason.dispose();
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Choose a date, time and enter a short reason.'),
          ),
        );
      return;
    }
    final chosen = DateTime(
      date!.year,
      date!.month,
      date!.day,
      time!.hour,
      time!.minute,
    );
    if (!chosen.isAfter(DateTime.now())) {
      reason.dispose();
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Choose a future date and time.')),
        );
      return;
    }
    setState(() => sending = true);
    try {
      await ApiService.requestFacilityService(
        institutionId: (facility['id'] as num).toInt(),
        serviceId: (service['id'] as num).toInt(),
        appointmentAt:
            '${chosen.year.toString().padLeft(4, '0')}-${chosen.month.toString().padLeft(2, '0')}-${chosen.day.toString().padLeft(2, '0')}T${chosen.hour.toString().padLeft(2, '0')}:${chosen.minute.toString().padLeft(2, '0')}',
        reason: reason.text.trim(),
      );
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Your request has been sent to the hospital.'),
          ),
        );
    } catch (e) {
      if (mounted)
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(e.toString().replaceFirst('Exception: ', ''))),
        );
    } finally {
      reason.dispose();
      if (mounted) setState(() => sending = false);
    }
  }
}
