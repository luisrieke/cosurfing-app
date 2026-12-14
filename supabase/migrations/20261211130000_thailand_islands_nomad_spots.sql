-- Thailand: Khao Lak, every inhabited island with visitors and the nomad towns (75 new cities), with
-- the spellings people search for. Generated from scripts/data/nomad-hotspots.json (Thai entries) by
-- scripts/import-cities.mjs --hotspots-only --country TH --min-population 1 --dry-run; covers from
-- Wikimedia Commons. National-park islands without any settlement (Similan, Surin) are left out.
--
-- Covers are compact here: T/ = thumb.wikimedia.org/wikipedia/commons/thumb/, U/ = upload.wikimedia.org/wikipedia/commons/.

with r(slug, name, geonames_id, region, lat, lng, population, radius, zoom, cover, author, file) as (
  values
    ('takua-pa', 'Takua Pa', 1150452, 'Phang Nga', 8.8705, 98.34383, 48004, 5, 13, 'U/f/fa/Bang_Muang_Beach.jpg', 'No machine-readable author provided. Oatz assumed (based on copyright claims)., Public domain', 'Bang_Muang_Beach.jpg'),
    ('thai-mueang', 'Thai Mueang', 1150317, 'Phang Nga', 8.39914, 98.26061, 10000, 6, 13, null, null, null),
    ('phang-nga', 'Phang Nga', 1151464, 'Phang Nga', 8.45091, 98.52985, 9676, 4, 14, 'T/1/1c/Phang_Nga_City_Hall.jpg/1280px-Phang_Nga_City_Hall.jpg', 'Oatz, Public domain', 'Phang_Nga_City_Hall.jpg'),
    ('patong', 'Patong', 6941772, 'Phuket', 7.89607, 98.29661, 14797, 3, 14, 'T/3/36/Patong_Beach_%281%29.jpg/1280px-Patong_Beach_%281%29.jpg', 'Wolfgang Holzem, CC BY-SA 4.0', 'Patong_Beach_(1).jpg'),
    ('kathu', 'Kathu', 1153035, 'Phuket', 7.91779, 98.33322, 34835, 3, 14, 'T/5/5f/View_from_Royal_Paradise_%28%E0%B8%AB%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B9%88%E0%B8%B2%E0%B8%95%E0%B8%AD%E0%B8%87%29_-_panoramio.jpg/1280px-View_from_Royal_Paradise_%28%E0%B8%AB%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B9%88%E0%B8%B2%E0%B8%95%E0%B8%AD%E0%B8%87%29_-_panoramio.jpg', 'Tuderna, CC BY 3.0', 'View_from_Royal_Paradise_(%E0%B8%AB%E0%B8%B2%E0%B8%94%E0%B8%9B%E0%B9%88%E0%B8%B2%E0%B8%95%E0%B8%AD%E0%B8%87)_-_panoramio.jpg'),
    ('thalang', 'Thalang', 1150296, 'Phuket', 8.03169, 98.33408, 20000, 4, 14, null, null, null),
    ('krabi', 'Krabi', 1152633, 'Krabi', 8.07257, 98.91052, 31219, 4, 14, 'T/8/84/Krabi_-_Krabbenskulptur_-_0001.jpg/1280px-Krabi_-_Krabbenskulptur_-_0001.jpg', 'Stefan Fussan, CC BY-SA 3.0', 'Krabi_-_Krabbenskulptur_-_0001.jpg'),
    ('trang', 'Trang', 1150007, 'Trang', 7.55633, 99.61141, 66713, 4, 14, 'T/4/49/Trang_City_Hall.jpg/1280px-Trang_City_Hall.jpg', 'Oatz, Public domain', 'Trang_City_Hall.jpg'),
    ('satun', 'Satun', 1606376, 'Satun', 6.62314, 100.06676, 34544, 4, 14, 'U/8/8a/River_and_village_in_Satun.jpg', 'furibond, CC BY-SA 2.0', 'River_and_village_in_Satun.jpg'),
    ('hat-yai', 'Hat Yai', 1610780, 'Songkhla', 7.00836, 100.47668, 191696, 7, 13, 'U/0/08/Hatyaicity1.jpg', 'Rukterna at Thai Wikipedia, CC BY-SA 3.0', 'Hatyaicity1.jpg'),
    ('songkhla', 'Songkhla', 1606147, 'Songkhla', 7.19882, 100.5951, 61758, 5, 13, 'T/3/3a/City_of_Songkhla.jpg/1280px-City_of_Songkhla.jpg', 'Tarik Abdel Monem, CC BY 2.0', 'City_of_Songkhla.jpg'),
    ('ranong', 'Ranong', 1150965, 'Ranong', 9.96583, 98.63476, 24561, 4, 14, null, null, null),
    ('surat-thani', 'Surat Thani', 1150515, 'Surat Thani', 9.14011, 99.33311, 132040, 5, 13, 'T/f/fb/Surat_Thani_waterfront.jpg/1280px-Surat_Thani_waterfront.jpg', 'Ahoerstemeier, CC BY-SA 3.0', 'Surat_Thani_waterfront.jpg'),
    ('nakhon-si-thammarat', 'Nakhon Si Thammarat', 1151933, 'Nakhon Si Thammarat', 8.43333, 99.96667, 102152, 5, 13, 'T/5/51/Busy_Thai_street.jpg/1280px-Busy_Thai_street.jpg', 'Adam Carr at English Wikipedia, Public domain', 'Busy_Thai_street.jpg'),
    ('chumphon', 'Chumphon', 1153557, 'Chumphon', 10.4957, 99.17971, 55835, 5, 13, 'T/c/c7/Nationalmuseum_Chumphon.jpg/1280px-Nationalmuseum_Chumphon.jpg', 'Media lib, CC BY-SA 3.0', 'Nationalmuseum_Chumphon.jpg'),
    ('pattaya', 'Pattaya', 1614295, 'Chon Buri', 12.93333, 100.88333, 116417, 6, 13, 'T/e/ec/Pattaya_beach_from_view_point.jpg/1280px-Pattaya_beach_from_view_point.jpg', 'Sergey S. Dukachev, CC BY-SA 3.0', 'Pattaya_beach_from_view_point.jpg'),
    ('si-racha', 'Si Racha', 1606250, 'Chon Buri', 13.17283, 100.93159, 178916, 5, 13, 'U/9/9f/Sirachaskyline.jpg', 'English Wikipedia User:Rukterna, Public domain', 'Sirachaskyline.jpg'),
    ('ko-si-chang', 'Ko Si Chang', 1609479, 'Chon Buri', 13.16389, 100.80547, 5000, 3, 14, null, null, null),
    ('rayong', 'Rayong', 1607017, 'Rayong', 12.68095, 101.25798, 106737, 6, 13, 'T/e/e6/RayongView.jpg/1280px-RayongView.jpg', 'User:YukioSanjo, CC BY-SA 3.0', 'RayongView.jpg'),
    ('chanthaburi', 'Chanthaburi', 1611269, 'Chanthaburi', 12.60961, 102.10447, 99819, 5, 13, 'U/e/e6/Chanthaburi_City.jpg', 'Ajtnk, Public domain', 'Chanthaburi_City.jpg'),
    ('trat', 'Trat', 1605279, 'Trat', 12.24364, 102.51514, 21590, 4, 14, 'T/0/0e/Trat_Airport_in_Thailand.jpg/1280px-Trat_Airport_in_Thailand.jpg', 'thalling55, CC BY 2.0', 'Trat_Airport_in_Thailand.jpg'),
    ('ko-chang', 'Ko Chang', 13590588, 'Trat', 12.04513, 102.30033, 12346, 10, 12, 'T/f/f9/Koh_Chang_eastern_bay_panorama.jpg/1280px-Koh_Chang_eastern_bay_panorama.jpg', 'VascoPlanet Photography, Thailand section, CC BY 3.0', 'Koh_Chang_eastern_bay_panorama.jpg'),
    ('ko-kut', 'Ko Kut', 8355831, 'Trat', 11.6579, 102.54162, 2900, 8, 13, 'T/c/c8/Koh_Kut%2C_Thailand%2C_Palm_trees%2C_Lagoon.jpg/1280px-Koh_Kut%2C_Thailand%2C_Palm_trees%2C_Lagoon.jpg', 'Vyacheslav Argenberg, CC BY 4.0', 'Koh_Kut,_Thailand,_Palm_trees,_Lagoon.jpg'),
    ('cha-am', 'Cha-am', 1153807, 'Phetchaburi', 12.8, 99.96667, 49375, 5, 13, 'U/e/e9/Cha_Am_Beach.jpg', 'Ahoerstemeier, CC BY-SA 3.0', 'Cha_Am_Beach.jpg'),
    ('prachuap-khiri-khan', 'Prachuap Khiri Khan', 1151074, 'Prachuap Khiri Khan', 11.82098, 99.7841, 33521, 4, 14, null, null, null),
    ('kanchanaburi', 'Kanchanaburi', 1153081, 'Kanchanaburi', 14.00412, 99.54832, 63699, 5, 13, 'T/6/65/Kanchanaburi%2C_Kwai_River_and_River_Kwai_bridge%2C_Thailand.jpg/1280px-Kanchanaburi%2C_Kwai_River_and_River_Kwai_bridge%2C_Thailand.jpg', 'Vyacheslav Argenberg, CC BY 4.0', 'Kanchanaburi,_Kwai_River_and_River_Kwai_bridge,_Thailand.jpg'),
    ('chiang-dao', 'Chiang Dao', 1153673, 'Chiang Mai', 19.36542, 98.96453, 10000, 5, 13, 'T/f/f1/Doi_Chiang_Dao_in_the_clouds.jpg/1280px-Doi_Chiang_Dao_in_the_clouds.jpg', 'Takeaway, CC BY-SA 3.0', 'Doi_Chiang_Dao_in_the_clouds.jpg'),
    ('lampang', 'Lampang', 1152473, 'Lampang', 18.29232, 99.49277, 156139, 5, 13, 'T/b/b6/10340_Lampang.jpg/1280px-10340_Lampang.jpg', 'YashiWong, CC BY-SA 3.0', '10340_Lampang.jpg'),
    ('nan', 'Nan', 1608452, 'Nan', 18.78378, 100.77899, 24670, 4, 14, 'T/0/05/Wat_Ming_Mueang_Nan_02.jpg/1280px-Wat_Ming_Mueang_Nan_02.jpg', 'Takeaway, CC BY-SA 3.0', 'Wat_Ming_Mueang_Nan_02.jpg'),
    ('mae-hong-son', 'Mae Hong Son', 1152222, 'Mae Hong Son', 19.30029, 97.96852, 9109, 4, 14, 'T/c/c4/Mae_Hong_Son_%282007-02-473%29.jpg/1280px-Mae_Hong_Son_%282007-02-473%29.jpg', 'Vyacheslav Argenberg, CC BY 2.0', 'Mae_Hong_Son_(2007-02-473).jpg'),
    ('sukhothai', 'Sukhothai', 1150533, 'Sukhothai', 17.00778, 99.823, 37000, 5, 13, 'T/6/65/Tuk-tuk_in_Sukhothai_02.JPG/1280px-Tuk-tuk_in_Sukhothai_02.JPG', 'Ilya Plekhanov, CC BY-SA 3.0', 'Tuk-tuk_in_Sukhothai_02.JPG'),
    ('phitsanulok', 'Phitsanulok', 1607708, 'Phitsanulok', 16.82481, 100.25858, 62584, 5, 13, 'T/6/6d/Phitsanulok_skyline.JPG/1280px-Phitsanulok_skyline.JPG', 'Alex Jonlin at en.wikipedia, Public domain', 'Phitsanulok_skyline.JPG'),
    ('mae-sot', 'Mae Sot', 1152188, 'Tak', 16.71667, 98.56667, 44563, 5, 13, 'T/1/15/Thai-Myanmar_friendship_bridge.jpg/1280px-Thai-Myanmar_friendship_bridge.jpg', 'Lerdsuwa, CC BY-SA 3.0', 'Thai-Myanmar_friendship_bridge.jpg'),
    ('pak-chong', 'Pak Chong', 1608057, 'Nakhon Ratchasima', 14.70802, 101.41614, 48999, 6, 13, 'T/7/71/Nong_Sarai%2C_Pak_Chong_District%2C_Nakhon_Ratchasima_30130%2C_Thailand_-_panoramio.jpg/1280px-Nong_Sarai%2C_Pak_Chong_District%2C_Nakhon_Ratchasima_30130%2C_Thailand_-_panoramio.jpg', '::::=UT=::::, CC BY-SA 3.0', 'Nong_Sarai,_Pak_Chong_District,_Nakhon_Ratchasima_30130,_Thailand_-_panoramio.jpg'),
    ('nakhon-ratchasima', 'Nakhon Ratchasima', 1608529, 'Nakhon Ratchasima', 14.97066, 102.10196, 126391, 6, 13, 'U/8/8d/NKR_AERIAL.jpg', 'Lazydog, CC BY 3.0', 'NKR_AERIAL.jpg'),
    ('khon-kaen', 'Khon Kaen', 1609776, 'Khon Kaen', 16.44671, 102.833, 114459, 6, 13, 'T/d/da/Hotel_in_Khon_Kaen.jpg/1280px-Hotel_in_Khon_Kaen.jpg', 'Stefan Maurer, CC BY-SA 2.0', 'Hotel_in_Khon_Kaen.jpg'),
    ('udon-thani', 'Udon Thani', 1605239, 'Udon Thani', 17.41567, 102.78589, 130531, 6, 13, 'T/e/e8/Aerial_view_of_Udon_Thani_City.jpg/1280px-Aerial_view_of_Udon_Thani_City.jpg', 'KhunWasut, CC BY 3.0', 'Aerial_view_of_Udon_Thani_City.jpg'),
    ('nong-khai', 'Nong Khai', 1608232, 'Nong Khai', 17.87847, 102.742, 63609, 4, 14, 'U/4/41/Nong_Khai_Old_City_Hall.jpg', 'No machine-readable author provided. Oatz assumed (based on copyright claims)., Public domain', 'Nong_Khai_Old_City_Hall.jpg'),
    ('chiang-khan', 'Chiang Khan', 1611200, 'Loei', 17.89382, 101.65997, 10000, 3, 14, null, null, null),
    ('loei', 'Loei', 1609071, 'Loei', 17.49052, 101.72749, 35273, 4, 14, 'T/b/b9/Loei_Bus_Terminal_2.jpg/1280px-Loei_Bus_Terminal_2.jpg', 'Christophe95, CC BY-SA 4.0', 'Loei_Bus_Terminal_2.jpg'),
    ('ubon-ratchathani', 'Ubon Ratchathani', 1605245, 'Ubon Ratchathani', 15.23844, 104.84866, 122533, 6, 13, 'T/b/b8/Ubon_Ratchathani_train_station_01.JPG/1280px-Ubon_Ratchathani_train_station_01.JPG', 'Ilya Plekhanov, CC BY-SA 3.0', 'Ubon_Ratchathani_train_station_01.JPG'),
    ('khao-lak', 'Khao Lak', null, 'Phang Nga', 8.645, 98.25, 15000, 8, 13, 'T/1/13/Khao_Lak_Beach%2C_Thailand.jpg/1280px-Khao_Lak_Beach%2C_Thailand.jpg', 'Vyacheslav Argenberg, CC BY 4.0', 'Khao_Lak_Beach,_Thailand.jpg'),
    ('bang-sak', 'Bang Sak', null, 'Phang Nga', 8.78, 98.26, 3000, 4, 14, null, null, null),
    ('ko-yao-noi', 'Ko Yao Noi', 1152640, 'Phang Nga', 8.13, 98.61, 4000, 5, 13, null, null, null),
    ('ko-yao-yai', 'Ko Yao Yai', null, 'Phang Nga', 7.98, 98.58, 6000, 7, 13, 'T/8/88/Ko_Yao_Yai.jpg/1280px-Ko_Yao_Yai.jpg', 'Ole.Pophal, CC BY-SA 2.0', 'Ko_Yao_Yai.jpg'),
    ('ko-kho-khao', 'Ko Kho Khao', null, 'Phang Nga', 8.96, 98.295, 1500, 5, 13, null, null, null),
    ('ko-phra-thong', 'Ko Phra Thong', null, 'Phang Nga', 9.0833, 98.2833, 300, 5, 13, null, null, null),
    ('phuket-town', 'Phuket Town', 1151254, 'Phuket', 7.8906, 98.3981, 79000, 4, 14, 'T/f/fa/%D0%9C%D1%83%D0%B7%D0%B5%D0%B9_Thai_Hua.JPG/1280px-%D0%9C%D1%83%D0%B7%D0%B5%D0%B9_Thai_Hua.JPG', 'Полина Славянская, CC BY 3.0', '%D0%9C%D1%83%D0%B7%D0%B5%D0%B9_Thai_Hua.JPG'),
    ('karon', 'Karon', 1157249, 'Phuket', 7.8477, 98.2985, 7000, 2.5, 14, 'T/c/c2/Karonbeach_2004.jpg/1280px-Karonbeach_2004.jpg', 'Unknown author, CC BY-SA 3.0', 'Karonbeach_2004.jpg'),
    ('kata', 'Kata', 1157243, 'Phuket', 7.8213, 98.307, 5000, 2.5, 14, null, null, null),
    ('kamala', 'Kamala', 1157266, 'Phuket', 7.9551, 98.2832, 8000, 3, 14, 'T/d/dd/Tha%C3%AFlande_2010_248.jpg/1280px-Tha%C3%AFlande_2010_248.jpg', 'Gossipguy, CC BY-SA 3.0', 'Tha%C3%AFlande_2010_248.jpg'),
    ('bang-tao', 'Bang Tao', null, 'Phuket', 7.998, 98.296, 10000, 4, 14, null, null, null),
    ('chalong', 'Chalong', 7091861, 'Phuket', 7.8447, 98.339, 18000, 3, 14, null, null, null),
    ('mai-khao', 'Mai Khao', 1156383, 'Phuket', 8.15, 98.3, 5000, 4, 14, null, null, null),
    ('ko-phi-phi', 'Ko Phi Phi', 7280467, 'Krabi', 7.745, 98.775, 3000, 4, 14, 'T/7/73/Isla_Ko_Phi_Phi_Don%2C_Tailandia%2C_2013-08-19%2C_DD_06.JPG/1280px-Isla_Ko_Phi_Phi_Don%2C_Tailandia%2C_2013-08-19%2C_DD_06.JPG', 'Diego Delso, CC BY-SA 3.0', 'Isla_Ko_Phi_Phi_Don,_Tailandia,_2013-08-19,_DD_06.JPG'),
    ('ko-jum', 'Ko Jum', null, 'Krabi', 7.8361, 98.9618, 3000, 5, 13, 'T/c/c5/Ko_Jum_boat.jpg/1280px-Ko_Jum_boat.jpg', 'https://www.flickr.com/photos/sweijsters/, CC BY 2.0', 'Ko_Jum_boat.jpg'),
    ('ko-lipe', 'Ko Lipe', null, 'Satun', 6.488, 99.303, 1000, 2, 14, 'T/8/8c/Koh_Lipe_island_coast.jpg/1280px-Koh_Lipe_island_coast.jpg', 'VascoPlanet World Photography, CC BY 3.0', 'Koh_Lipe_island_coast.jpg'),
    ('ko-bulon-lae', 'Ko Bulon Lae', null, 'Satun', 6.8335, 99.5383, 300, 3, 14, null, null, null),
    ('ko-tarutao', 'Ko Tarutao', null, 'Satun', 6.6108, 99.6516, 200, 8, 13, 'T/1/1b/Koh_Tarutao%2C_Thailand%2C_Ancient_Cambrian_deposits.jpg/1280px-Koh_Tarutao%2C_Thailand%2C_Ancient_Cambrian_deposits.jpg', 'Vyacheslav Argenberg, CC BY 4.0', 'Koh_Tarutao,_Thailand,_Ancient_Cambrian_deposits.jpg'),
    ('ko-mook', 'Ko Mook', null, 'Trang', 7.373, 99.2968, 1000, 3, 14, null, null, null),
    ('ko-kradan', 'Ko Kradan', null, 'Trang', 7.3141, 99.2535, 200, 2, 14, 'T/0/03/Ko_Kradan002.JPG/1280px-Ko_Kradan002.JPG', 'Tournasol7, CC BY-SA 4.0', 'Ko_Kradan002.JPG'),
    ('ko-ngai', 'Ko Ngai', null, 'Krabi', 7.4169, 99.2076, 200, 2, 14, 'T/6/6d/Koh_Ngai_07.jpg/1280px-Koh_Ngai_07.jpg', 'Khunkay, CC BY-SA 3.0', 'Koh_Ngai_07.jpg'),
    ('ko-libong', 'Ko Libong', null, 'Trang', 7.25, 99.39, 6000, 5, 13, null, null, null),
    ('ko-sukorn', 'Ko Sukorn', null, 'Trang', 7.1004, 99.5813, 2500, 4, 14, null, null, null),
    ('ko-phayam', 'Ko Phayam', null, 'Ranong', 9.7332, 98.4047, 500, 4, 14, 'T/a/af/Thailand_-_Koh_Phayam_%2824873552885%29.jpg/1280px-Thailand_-_Koh_Phayam_%2824873552885%29.jpg', 'Visions of Domino, CC BY 2.0', 'Thailand_-_Koh_Phayam_(24873552885).jpg'),
    ('ko-chang-ranong', 'Ko Chang Ranong', null, 'Ranong', 9.8341, 98.4507, 300, 4, 14, null, null, null),
    ('ko-taen', 'Ko Taen', null, 'Surat Thani', 9.3726, 99.9454, 200, 2, 14, 'T/7/79/Ko_Tan%2C_Samui%2C_2014%2C_february_-_panoramio_%285%29.jpg/1280px-Ko_Tan%2C_Samui%2C_2014%2C_february_-_panoramio_%285%29.jpg', 'Roma Neus, CC BY 3.0', 'Ko_Tan,_Samui,_2014,_february_-_panoramio_(5).jpg'),
    ('khanom', 'Khanom', null, 'Nakhon Si Thammarat', 9.19, 99.86, 10000, 6, 13, 'U/0/08/Wat_Kradangnga.jpg', 'Ahoerstemeier, CC BY-SA 3.0', 'Wat_Kradangnga.jpg'),
    ('ko-lan', 'Ko Lan', 1617483, 'Chon Buri', 12.9164, 100.7777, 3000, 3, 14, 'T/6/6f/Ta_Yai_Beach_0001.jpg/1280px-Ta_Yai_Beach_0001.jpg', 'Stefan Fussan, CC BY-SA 3.0', 'Ta_Yai_Beach_0001.jpg'),
    ('bang-saen', 'Bang Saen', null, 'Chon Buri', 13.288, 100.91, 40000, 4, 14, 'T/e/e9/Bang_Saen_01.JPG/1280px-Bang_Saen_01.JPG', 'atreyu, CC BY-SA 3.0', 'Bang_Saen_01.JPG'),
    ('ko-samet', 'Ko Samet', null, 'Rayong', 12.565, 101.455, 1000, 4, 14, 'T/5/53/Beach_Sea_Breeze_Koh_Samet.jpg/1280px-Beach_Sea_Breeze_Koh_Samet.jpg', 'Bjørn Erik Pedersen, CC BY-SA 3.0', 'Beach_Sea_Breeze_Koh_Samet.jpg'),
    ('ko-wai', 'Ko Wai', null, 'Trat', 11.9006, 102.4046, 100, 2, 14, 'T/c/c3/Southern_dock_of_Ko_Wai_island.jpg/1280px-Southern_dock_of_Ko_Wai_island.jpg', 'VascoPlanet Photography, CC BY 3.0', 'Southern_dock_of_Ko_Wai_island.jpg'),
    ('pranburi', 'Pranburi', 1151063, 'Prachuap Khiri Khan', 12.3849, 99.9016, 47000, 6, 13, null, null, null),
    ('ban-krut', 'Ban Krut', null, 'Prachuap Khiri Khan', 11.38, 99.57, 5000, 4, 14, null, null, null),
    ('ayutthaya', 'Ayutthaya', 1607532, 'Phra Nakhon Si Ayutthaya', 14.3517, 100.5774, 51000, 5, 13, 'U/5/50/Naresuan-Road-Ayutthaya.jpg', 'Kounosu, CC BY-SA 3.0', 'Naresuan-Road-Ayutthaya.jpg')
),
items as (
  select jsonb_strip_nulls(jsonb_build_object(
           'slug', r.slug, 'name', r.name, 'geonames_id', r.geonames_id, 'country_code', 'TH', 'country_name', 'Thailand',
           'continent', 'AS', 'region', r.region, 'lat', r.lat, 'lng', r.lng, 'population', r.population,
           'timezone', 'Asia/Bangkok', 'is_hotspot', true, 'crawl_radius_km', r.radius, 'zoom', r.zoom,
           'cover_url', u.url,
           'cover_thumb_url', case when u.url like '%/1280px-%' then replace(u.url, '/1280px-', '/500px-') else u.url end,
           'cover_attribution', case when r.author is not null then 'Photo: ' || r.author || ', via Wikimedia Commons' end,
           'cover_source_url', case when r.file is not null then 'https://commons.wikimedia.org/wiki/File:' || r.file end
         )) as item
    from r
   cross join lateral (
     select replace(replace(r.cover, 'T/', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/'),
                    'U/', 'https://upload.wikimedia.org/wikipedia/commons/') as url
   ) u
)
select public.import_cities((select jsonb_agg(item) from items)) as result;

-- Regions for the Thai hotspots that had none, so "Krabi", "Phuket" or "Surat Thani" find them.
update public.cities c
   set region = v.region
  from (values ('ko-pha-ngan', 'Surat Thani'), ('ko-tao', 'Surat Thani'), ('ko-lanta', 'Krabi'), ('ao-nang', 'Krabi'),
               ('rawai', 'Phuket'), ('pai', 'Mae Hong Son'), ('ko-mak', 'Trat')) as v(slug, region)
 where c.slug = v.slug and c.country_code = 'TH' and c.region is null;

-- Other spellings and the beaches and villages inside each city's area ("Chaweng" finds Ko Samui):
-- one line per city, "City|alias;alias;...".
with src(t) as (values ($$Chiang Mai|Chiangmai;Chiang Mei;Nimman;Nimmanhaemin;Nimmanhemin;Old City Chiang Mai;Santitham;Hang Dong;Mae Rim;เชียงใหม่
Ko Pha-ngan|Koh Phangan;Koh Pha Ngan;Ko Phangan;Koh Pangan;Ko Pangan;Phangan;Pha Ngan;Thong Sala;Thongsala;Haad Rin;Hat Rin;Srithanu;Sri Thanu;Haad Yao;Ban Tai;Ban Khai;Chaloklum;Chaloklam;เกาะพะงัน
Bangkok|Krung Thep;Krung Thep Maha Nakhon;Bangkoh;Bankok;Sukhumvit;Silom;Thonglor;Thong Lo;Ekkamai;Nonthaburi;กรุงเทพ;กรุงเทพมหานคร
Pai|Pai Mae Hong Son;ปาย
Chiang Rai|Chiangrai;Chiang Ray;เชียงราย
Ao Nang|Aonang;Ao Nang Beach;Railay;Railay Beach;Rai Leh;Klong Muang;Tubkaek;Nopparat Thara;อ่าวนาง
Ko Samui|Koh Samui;Samui;Chaweng;Lamai;Bophut;Bo Phut;Fisherman's Village;Maenam;Mae Nam;Nathon;Na Thon;Choeng Mon;Bang Rak;Plai Laem;เกาะสมุย
Ko Lanta|Koh Lanta;Lanta;Ko Lanta Yai;Saladan;Sala Dan;Long Beach Lanta;Klong Dao;Khlong Dao;Klong Nin;Lanta Old Town;เกาะลันตา
Ko Tao|Koh Tao;Sairee;Sairee Beach;Mae Haad;Chalok Baan Kao;Ko Nang Yuan;Koh Nang Yuan;เกาะเต่า
Rawai|Nai Harn;Naiharn;Nai Han;Rawai Beach;Phuket Rawai;ราไวย์
Hua Hin|Huahin;Hua-Hin;Khao Takiab;Khao Tao;หัวหิน
Ko Mak|Koh Mak;Ko Maak;Koh Maak;Ko Kham;Koh Kham;เกาะหมาก
Khao Lak|Kao Lak;Khaolak;Kaolak;Khao Lak Beach;Bang Niang;Khuk Khak;Khukkhak;Nang Thong;Bang La On;Lam Kaen;เขาหลัก
Bang Sak|Bangsak;Bang Sak Beach;Pakarang;Ban Nam Khem;บางสัก
Takua Pa|Takuapa;Takua Pa Old Town;ตะกั่วป่า
Thai Mueang|Thai Muang;Thaimueang;Natai;Natai Beach;Khok Kloi;ท้ายเหมือง
Phang Nga|Phangnga;Pang Nga;Phang-nga;Phang Nga Town;Phang Nga Bay;พังงา
Ko Yao Noi|Koh Yao Noi;Koh Yao;Ko Yao;Yao Noi;เกาะยาวน้อย
Ko Yao Yai|Koh Yao Yai;Yao Yai;เกาะยาวใหญ่
Ko Kho Khao|Koh Kho Khao;Koh Khor Khao;Ko Ko Khao;Kho Khao Island;เกาะคอเขา
Ko Phra Thong|Koh Phra Thong;Koh Prathong;Ko Prathong;เกาะพระทอง
Phuket Town|Phuket City;Mueang Phuket;Phuket Old Town;Puket;ภูเก็ต
Patong|Patong Beach;Pa Tong;Patong Phuket;ป่าตอง
Karon|Karon Beach;Hat Karon;กะรน
Kata|Kata Beach;Kata Noi;Hat Kata;กะตะ
Kamala|Kamala Beach;Surin Beach;Hat Kamala;กมลา
Bang Tao|Bangtao;Bang Tao Beach;Cherngtalay;Choeng Thale;Cherng Talay;Laguna Phuket;Layan;บางเทา
Chalong|Ban Chalong;Chalong Bay;ฉลอง
Kathu|Kathu Phuket;กะทู้
Thalang|Thalang Phuket;Talang;ถลาง
Mai Khao|Mai Khao Beach;Maikhao;Nai Yang;Phuket Airport;ไม้ขาว
Krabi|Krabi Town;Krabi City;Mueang Krabi;กระบี่
Ko Phi Phi|Koh Phi Phi;Phi Phi;Phi Phi Island;Phi Phi Islands;Ko Phi Phi Don;Tonsai Village;Ton Sai;Koh Pee Pee;เกาะพีพี
Ko Jum|Koh Jum;Ko Pu;Koh Pu;Koh Jam;เกาะจำ
Ko Lipe|Koh Lipe;Lipe;Ko Adang;Koh Adang;เกาะหลีเป๊ะ
Ko Bulon Lae|Koh Bulon;Koh Bulon Lae;Ko Bulon;Bulon Lae;เกาะบุโหลนเล
Ko Tarutao|Koh Tarutao;Tarutao;เกาะตะรุเตา
Ko Mook|Koh Mook;Ko Muk;Koh Muk;เกาะมุก
Ko Kradan|Koh Kradan;Kradan;เกาะกระดาน
Ko Ngai|Koh Ngai;Ko Hai;Koh Hai;เกาะไหง
Ko Libong|Koh Libong;Libong;เกาะลิบง
Ko Sukorn|Koh Sukorn;Ko Sukon;Koh Sukon;เกาะสุกร
Trang|Mueang Trang;ตรัง
Satun|Mueang Satun;Pak Bara;Pakbara;สตูล
Hat Yai|Haad Yai;Hatyai;Had Yai;หาดใหญ่
Songkhla|Singora;Samila Beach;สงขลา
Ranong|Mueang Ranong;ระนอง
Ko Phayam|Koh Phayam;Ko Payam;Koh Payam;Phayam;เกาะพยาม
Ko Chang Ranong|Koh Chang Ranong;Ko Chang Noi;Koh Chang Noi;Ko Chang (Ranong);เกาะช้าง ระนอง
Ko Taen|Koh Taen;Koh Tan;Ko Tan;เกาะแตน
Khanom|Khanom Beach;Kanom;ขนอม
Surat Thani|Surat;Suratthani;Ban Don;สุราษฎร์ธานี
Nakhon Si Thammarat|Nakhon Si;Nakhon Sri Thammarat;Ligor;นครศรีธรรมราช
Chumphon|Chumporn;Thung Wua Laen;ชุมพร
Pattaya|Pataya;Phatthaya;Jomtien;Jomtien Beach;Naklua;Pratumnak;Pattaya City;พัทยา
Ko Lan|Koh Larn;Ko Larn;Koh Lan;Coral Island Pattaya;เกาะล้าน
Si Racha|Sriracha;Siracha;ศรีราชา
Bang Saen|Bangsaen;Bang Saen Beach;Saen Suk;บางแสน
Ko Si Chang|Koh Sichang;Ko Sichang;Koh Si Chang;เกาะสีชัง
Rayong|Mueang Rayong;Ban Phe;ระยอง
Ko Samet|Koh Samet;Ko Samed;Koh Samed;Samet;Sai Kaew;เกาะเสม็ด
Chanthaburi|Chantaburi;Chanthabun;จันทบุรี
Trat|Mueang Trat;Laem Ngop;ตราด
Ko Chang|Koh Chang;Ko Chang Trat;Koh Chang Trat;White Sand Beach;Klong Prao;Kai Bae;Lonely Beach;Bang Bao;เกาะช้าง
Ko Kut|Koh Kood;Ko Kood;Koh Kut;Kood Island;เกาะกูด
Ko Wai|Koh Wai;เกาะหวาย
Cha-am|Cha Am;Chaam;Cha-Am Beach;ชะอำ
Pranburi|Pran Buri;Pak Nam Pran;Khao Kalok;ปราณบุรี
Prachuap Khiri Khan|Prachuap;Ao Manao;ประจวบคีรีขันธ์
Ban Krut|Bang Krut;Ban Krood;Bankrut;บ้านกรูด
Kanchanaburi|Kanchanaburi Town;River Kwai;Kwai;กาญจนบุรี
Ayutthaya|Ayuthaya;Ayudhya;Phra Nakhon Si Ayutthaya;อยุธยา
Chiang Dao|Chiangdao;Jiang Dao;เชียงดาว
Lampang|Lampang City;ลำปาง
Nan|Nan City;Mueang Nan;น่าน
Mae Hong Son|Maehongson;Mae Hongson;แม่ฮ่องสอน
Sukhothai|Sukhotai;New Sukhothai;Old Sukhothai;สุโขทัย
Phitsanulok|Pitsanulok;Phitsanuloke;พิษณุโลก
Mae Sot|Maesot;Mae Sod;แม่สอด
Pak Chong|Khao Yai;Khao Yai National Park;Pakchong;ปากช่อง
Nakhon Ratchasima|Korat;Khorat;Nakhon Rachasima;โคราช;นครราชสีมา
Khon Kaen|Khonkaen;Kon Kaen;ขอนแก่น
Udon Thani|Udon;Udonthani;Udorn;อุดรธานี
Nong Khai|Nongkhai;Nong Kai;หนองคาย
Chiang Khan|Chiangkhan;Chiang Karn;เชียงคาน
Loei|Mueang Loei;เลย
Ubon Ratchathani|Ubon;Ubonratchathani;อุบลราชธานี$$)),
pairs as (
  select split_part(l, '|', 1) as city, unnest(string_to_array(split_part(l, '|', 2), ';')) as alias
    from src, unnest(string_to_array(t, E'\n')) l
)
insert into public.city_names (city_id, name, key, source)
select c.id, p.alias, public.search_key(p.alias), 'manual'
  from pairs p
  join public.cities c on c.country_code = 'TH' and c.name = p.city
 where public.search_key(p.alias) <> '' and public.search_key(p.alias) <> public.search_key(c.name)
on conflict do nothing;

-- Island groups, provinces and the Andaman coast for the search dropdown.
insert into public.areas (slug, name, kind, country_code, region, aliases, south, north, west, east) values
  ('krabi-province', 'Krabi Province', 'region', 'TH', 'Krabi', '{Krabi,"Changwat Krabi","Krabi area"}', 7.40, 8.50, 98.60, 99.30),
  ('phang-nga-province', 'Phang Nga Province', 'region', 'TH', 'Phang Nga', '{"Phang Nga",Phangnga,"Pang Nga","Phang Nga Bay","Khao Lak area"}', 7.90, 9.35, 98.10, 98.75),
  ('samui-archipelago', 'Samui Archipelago', 'island', 'TH', null, '{"Gulf Islands","Ko Samui Archipelago","Koh Samui islands","Samui islands"}', 9.30, 10.15, 99.75, 100.15),
  ('ko-chang-archipelago', 'Ko Chang Archipelago', 'island', 'TH', null, '{"Koh Chang Archipelago","Trat Islands","Mu Ko Chang"}', 11.55, 12.20, 102.20, 102.65),
  ('trang-islands', 'Trang Islands', 'island', 'TH', null, '{"Trang islands","Ko Mook Ko Kradan"}', 7.05, 7.50, 99.15, 99.60),
  ('satun-islands', 'Satun Islands', 'island', 'TH', null, '{Tarutao,"Adang Archipelago","Ko Lipe islands","Koh Lipe islands"}', 6.40, 6.90, 99.20, 99.75),
  ('andaman-coast', 'Andaman Coast', 'region', 'TH', null, '{"Andaman Sea",Andamanensee,"Thai Andaman Coast","Andaman islands Thailand"}', 6.40, 10.00, 98.10, 99.70)
on conflict (slug) do nothing;

update public.areas
   set aliases = '{"Ko Phuket","Koh Phuket","Phuket Island",Puket,ภูเก็ต}'
 where slug = 'phuket';
