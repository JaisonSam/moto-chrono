-- Seed official MotoChrono circuits & sprint segments matching src/engine/tracks.ts
-- so FK constraints on sessions/laps resolve cleanly from day 1.

insert into public.tracks (id, name, location, mode, category, length_meters, origin_lat, origin_lon, is_official)
values
  ('aruani-grid', 'Aruani Grid', 'Bengaluru • 811m Karting / Mini-Moto Circuit', 'circuit', 'karting', 811, 12.877442, 77.742186, true),
  ('meco-kartopia', 'Meco Kartopia', 'Bengaluru • 1.16 km Karting / Mini-Moto Circuit', 'circuit', 'karting', 1157, 13.115715, 77.672001, true),
  ('kari-motor-speedway', 'Kari Motor Speedway', 'Coimbatore • 2.01 km Technical Circuit', 'circuit', 'circuit', 2012, 10.900366, 77.047777, true),
  ('coastt-coimbatore', 'CoASTT High Performance Centre', 'Coimbatore • 3.80 km Motorsport Circuit', 'circuit', 'circuit', 3803, 11.125234, 77.183647, true),
  ('mmrt-chennai', 'MMRT (Madras International Circuit)', 'Chennai • 3.72 km Full Race Circuit', 'circuit', 'circuit', 3717, 13.004868, 79.979831, true),
  ('nandi-twisties', 'Nandi Hill Road Sprint', 'Chikkaballapur • 1.36 km Switchback Hillclimb', 'point_to_point', 'hillclimb', 1356, 13.364034, 77.683670, true),
  ('custom-open-road', 'Open Track / Live GPS', 'Anywhere • Drop Start/Finish Gate While Riding', 'circuit', 'custom', 0, 12.876800, 77.742800, true)
on conflict (id) do nothing;
